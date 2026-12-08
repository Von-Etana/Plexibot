import { z } from 'zod';

export const candleSchema = z
  .object({
    time: z.number().int().nonnegative(),
    open: z.number().positive(),
    high: z.number().positive(),
    low: z.number().positive(),
    close: z.number().positive(),
    volume: z.number().nonnegative(),
  })
  .refine(
    (c) =>
      c.low <= Math.min(c.open, c.close) && c.high >= Math.max(c.open, c.close),
  );
export type Candle = z.infer<typeof candleSchema>;
export type Side = 'long' | 'short';
export interface Signal {
  symbol: string;
  side: Side;
  entry: number;
  stop: number;
  time: number;
}
export interface MarketContext {
  botId: string;
  strategyId: string;
  symbol: string;
  timeframe: string;
  candles: Candle[];
  params: Record<string, number | string | boolean>;
}
export interface Position {
  id: string;
  botId: string;
  strategyId: string;
  symbol: string;
  side: Side;
  entry: number;
  initialR: number;
  initialQuantity: number;
  quantity: number;
  stop: number;
  partialClosed: boolean;
  partialFilled: number;
  version: number;
}
export interface OrderIntent {
  idempotencyKey: string;
  botId: string;
  strategyId: string;
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  reduceOnly: boolean;
  positionId: string;
}
export interface Fill {
  id: string;
  orderKey: string;
  quantity: number;
  price: number;
  fee: number;
}
export type RiskDecision =
  | { approved: true; quantity: number; riskAmount: number }
  | { approved: false; reason: string };
export type Action =
  | {
      kind: 'partial';
      idempotencyKey: string;
      positionId: string;
      quantity: number;
    }
  | { kind: 'stop'; idempotencyKey: string; positionId: string; price: number };
export interface Strategy {
  id: string;
  name: string;
  defaultParams: Record<string, number | string | boolean>;
  paramSchema: z.ZodType;
  evaluate(ctx: MarketContext): Signal[];
  manage?(position: Position, ctx: MarketContext): Action[];
}
export class StrategyRegistry {
  private readonly strategies = new Map<string, Strategy>();
  register(strategy: Strategy): void {
    if (this.strategies.has(strategy.id)) throw new Error('Duplicate strategy');
    strategy.paramSchema.parse(strategy.defaultParams);
    this.strategies.set(strategy.id, strategy);
  }
  get(id: string): Strategy {
    const strategy = this.strategies.get(id);
    if (!strategy) throw new Error('Unknown strategy');
    return strategy;
  }
  evaluate(id: string, ctx: MarketContext): Signal[] {
    const strategy = this.get(id);
    strategy.paramSchema.parse(ctx.params);
    ctx.candles.forEach((c) => candleSchema.parse(c));
    if (ctx.strategyId !== id) throw new Error('Strategy ownership mismatch');
    for (let i = 1; i < ctx.candles.length; i++) {
      if (ctx.candles[i].time <= ctx.candles[i - 1].time)
        throw new Error('Unordered candles');
    }
    return strategy.evaluate(ctx);
  }
}
