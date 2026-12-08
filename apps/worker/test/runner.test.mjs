import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPaperCandle } from '../src/paper-runner.ts';

class Store {
  state;
  async transaction(_id, initial, work) {
    const next = structuredClone(this.state ?? initial);
    const result = work(next);
    this.state = JSON.parse(JSON.stringify(next));
    return result;
  }
}
const strategy = {
  id: 's',
  paramSchema: { parse: (value) => value },
  evaluate: (ctx) => [
    {
      symbol: 'BTC/USD',
      side: 'long',
      entry: ctx.candles.at(-1).close,
      stop: 90,
      time: ctx.candles.at(-1).time,
    },
  ],
};
const config = {
  cash: 10000,
  context: {
    botId: 'b',
    strategyId: 's',
    symbol: 'BTC/USD',
    timeframe: '1m',
    params: {},
  },
  strategy,
  tickSize: 0.1,
  minStopDistance: 1,
  risk: {
    dayStartEquity: 10000,
    dailyLossPercent: 3,
    riskPercent: 1,
    stepSize: 0.01,
    minNotional: 5,
    maxOpenTrades: 3,
    maxExposure: 1000,
    maxCorrelatedExposure: 1000,
    maxQuoteAgeMs: 100,
    maxSpreadBps: 10,
    exchangeErrors: 0,
    maxExchangeErrors: 3,
    platformKilled: false,
    userKilled: false,
    strategyKilled: false,
    botKilled: false,
  },
};
const candle = (time, close) => ({
  time,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 1,
});
test('restart resumes the partial with one entry and one partial order', async () => {
  let store = new Store();
  await runPaperCandle(store, config, [candle(1, 100)]);
  await runPaperCandle(store, config, [candle(1, 100), candle(2, 112)]);
  const saved = store.state;
  store = new Store();
  store.state = saved;
  await runPaperCandle(store, config, [candle(1, 100), candle(2, 112)]);
  await runPaperCandle(store, config, [
    candle(1, 100),
    candle(2, 112),
    candle(3, 113),
  ]);
  assert.equal(Object.keys(store.state.broker.orders).length, 2);
  assert.equal(store.state.positions[0].partialClosed, true);
  assert.ok(store.state.positions[0].stop >= store.state.positions[0].entry);
});
test('reconciliation pauses a mismatched paper account', async () => {
  const store = new Store();
  await runPaperCandle(store, config, [candle(1, 100)]);
  store.state.broker.quantities[store.state.positions[0].id] = 99;
  await runPaperCandle(store, config, [candle(1, 100), candle(2, 112)]);
  assert.equal(store.state.paused, true);
  assert.equal(store.state.events.at(-1).kind, 'reconciliation_mismatch');
  assert.equal(Object.keys(store.state.broker.orders).length, 1);
});
