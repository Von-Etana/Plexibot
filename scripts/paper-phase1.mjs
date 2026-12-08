import { donchian } from '../packages/strategies/src/index.ts';
import { runPaperCandle } from '../apps/worker/src/paper-runner.ts';

class MemoryStore {
  state;
  async transaction(_bot, initial, work) {
    const next = structuredClone(this.state ?? initial);
    const result = work(next);
    this.state = structuredClone(next);
    return result;
  }
}
const config = {
  cash: 10000,
  context: {
    botId: 'demo-bot',
    strategyId: 'donchian',
    symbol: 'BTC/USD',
    timeframe: '1m',
    params: { period: 3, atrPeriod: 2, atrMultiplier: 2 },
  },
  strategy: donchian,
  tickSize: 0.01,
  minStopDistance: 0.1,
  risk: {
    dayStartEquity: 10000,
    dailyLossPercent: 5,
    riskPercent: 1,
    stepSize: 0.01,
    minNotional: 5,
    maxOpenTrades: 1,
    maxExposure: 1000,
    maxCorrelatedExposure: 1000,
    maxQuoteAgeMs: 120000,
    maxSpreadBps: 10,
    exchangeErrors: 0,
    maxExchangeErrors: 3,
    platformKilled: false,
    userKilled: false,
    strategyKilled: false,
    botKilled: false,
  },
};
const prices = [
  100, 101, 102, 106, 108, 114, 116, 117, 118, 119, 120, 110, 108,
];
const candles = prices.map((close, i) => ({
  time: i * 60000,
  open: close,
  high: close + 0.5,
  low: close - 0.5,
  close,
  volume: 10,
}));
const store = new MemoryStore();
for (let i = 0; i < candles.length; i++)
  await runPaperCandle(store, config, candles.slice(0, i + 1));
console.log(
  JSON.stringify(
    {
      orders: Object.values(store.state.broker.orders).map((o) => o.fill),
      events: store.state.events,
      equity: store.state.equity,
    },
    null,
    2,
  ),
);
