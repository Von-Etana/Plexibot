import {
  candleSchema,
  type Candle,
  type MarketContext,
  type Position,
  type Strategy,
} from '@plexi/core/trading';
import {
  PaperBroker,
  createPaperState,
  type PaperState,
} from '@plexi/exchange';
import { evaluateRisk, type RiskInput, type RiskDecision } from '@plexi/risk';
import { atr, managePosition, confirmPartial } from '@plexi/strategies';

export interface RunnerState {
  broker: PaperState;
  positions: Position[];
  lastTime: number;
  paused: boolean;
  audits: { key: string; decision: RiskDecision }[];
  events: { key: string; kind: string; positionId?: string }[];
  equity: { time: number; value: number }[];
}
export interface StateStore {
  transaction<T>(
    botId: string,
    initial: RunnerState,
    work: (state: RunnerState) => T,
  ): Promise<T>;
}
export const initialState = (cash: number): RunnerState => ({
  broker: createPaperState(cash),
  positions: [],
  lastTime: -1,
  paused: false,
  audits: [],
  events: [],
  equity: [],
});
export interface RunnerConfig {
  cash: number;
  context: Omit<MarketContext, 'candles'>;
  strategy: Strategy;
  risk: Omit<
    RiskInput,
    | 'equity'
    | 'entry'
    | 'stop'
    | 'side'
    | 'openTrades'
    | 'exposure'
    | 'correlatedExposure'
    | 'now'
    | 'quoteTime'
    | 'bid'
    | 'ask'
  >;
  tickSize: number;
  minStopDistance: number;
}
export async function runPaperCandle(
  store: StateStore,
  config: RunnerConfig,
  candles: Candle[],
): Promise<RunnerState> {
  const candle = candles.at(-1);
  if (!candle) throw new Error('No candles');
  candleSchema.parse(candle);
  config.strategy.paramSchema.parse(config.context.params);
  if (config.strategy.id !== config.context.strategyId)
    throw new Error('Strategy ownership mismatch');
  return store.transaction(
    config.context.botId,
    initialState(config.cash),
    (state) => {
      if (state.paused || candle.time <= state.lastTime) return state;
      const broker = new PaperBroker(state.broker);
      const positions = state.positions.filter((p) => p.quantity > 0);
      for (const position of positions) {
        const direction = position.side === 'long' ? 1 : -1;
        const held = state.broker.quantities[position.id] ?? 0;
        if (Math.abs(held - direction * position.quantity) > 1e-8) {
          state.paused = true;
          state.events.push({
            key: `reconcile:${candle.time}`,
            kind: 'reconciliation_mismatch',
            positionId: position.id,
          });
          return state;
        }
        const stopHit =
          position.side === 'long'
            ? candle.low <= position.stop
            : candle.high >= position.stop;
        if (stopHit) {
          const quote =
            position.side === 'long'
              ? Math.min(candle.open, position.stop)
              : Math.max(candle.open, position.stop);
          broker.execute(
            {
              idempotencyKey: `${position.id}:exit`,
              botId: position.botId,
              strategyId: position.strategyId,
              symbol: position.symbol,
              positionId: position.id,
              side: direction === 1 ? 'sell' : 'buy',
              quantity: position.quantity,
              reduceOnly: true,
            },
            quote,
          );
          position.quantity = 0;
          state.events.push({
            key: `${position.id}:exit`,
            kind: 'stop_filled',
            positionId: position.id,
          });
          continue;
        }
        const actions = managePosition(
          position,
          { ...config.context, price: candle.close, atr: atr(candles, 14) },
          {
            stepSize: config.risk.stepSize,
            tickSize: config.tickSize,
            minNotional: config.risk.minNotional,
            minStopDistance: config.minStopDistance,
          },
        );
        for (const action of actions) {
          if (action.kind === 'partial') {
            const fill = broker.execute(
              {
                idempotencyKey: action.idempotencyKey,
                botId: position.botId,
                strategyId: position.strategyId,
                symbol: position.symbol,
                positionId: position.id,
                side: direction === 1 ? 'sell' : 'buy',
                quantity: action.quantity,
                reduceOnly: true,
              },
              candle.close,
            );
            const updated = confirmPartial(
              position,
              action.quantity,
              fill.quantity,
            );
            Object.assign(position, updated);
          } else {
            position.stop = action.price;
            position.version++;
          }
          state.events.push({
            key: action.idempotencyKey,
            kind: action.kind,
            positionId: position.id,
          });
        }
      }
      const open = state.positions.filter((p) => p.quantity > 0);
      const equity =
        state.broker.cash +
        open.reduce(
          (sum, p) =>
            sum + p.quantity * candle.close * (p.side === 'long' ? 1 : -1),
          0,
        );
      const exposure = open.reduce(
        (sum, p) => sum + p.quantity * candle.close,
        0,
      );
      const signals = config.strategy.evaluate({ ...config.context, candles });
      for (const signal of signals.slice(0, 1)) {
        const key = `${config.context.botId}:${signal.symbol}:${signal.time}`;
        const decision = evaluateRisk({
          ...config.risk,
          equity,
          entry: signal.entry,
          stop: signal.stop,
          side: signal.side,
          openTrades: open.length,
          exposure,
          correlatedExposure: exposure,
          now: candle.time,
          quoteTime: candle.time,
          bid: candle.close,
          ask: candle.close,
        });
        state.audits.push({ key, decision });
        if (!decision.approved || open.length > 0) continue;
        const fill = broker.execute(
          {
            idempotencyKey: key,
            botId: config.context.botId,
            strategyId: config.context.strategyId,
            symbol: signal.symbol,
            positionId: key,
            side: signal.side === 'long' ? 'buy' : 'sell',
            quantity: decision.quantity,
            reduceOnly: false,
          },
          candle.close,
        );
        state.positions.push({
          id: key,
          botId: config.context.botId,
          strategyId: config.context.strategyId,
          symbol: signal.symbol,
          side: signal.side,
          entry: fill.price,
          initialR: Math.abs(fill.price - signal.stop),
          stop: signal.stop,
          quantity: fill.quantity,
          initialQuantity: fill.quantity,
          partialClosed: false,
          partialFilled: 0,
          version: 0,
        });
        state.events.push({ key, kind: 'opened', positionId: key });
      }
      state.lastTime = candle.time;
      state.equity.push({
        time: candle.time,
        value:
          state.broker.cash +
          state.positions.reduce(
            (sum, p) =>
              sum + p.quantity * candle.close * (p.side === 'long' ? 1 : -1),
            0,
          ),
      });
      return state;
    },
  );
}
