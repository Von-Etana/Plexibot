import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StrategyRegistry } from '@plexi/core/trading';
import { donchian, grid, meanReversion, trend } from '../src/index.ts';

const candles = (values) =>
  values.map((close, time) => ({
    time,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1,
  }));
test('trend cross emits both directions and validates parameters', () => {
  const registry = new StrategyRegistry();
  registry.register(trend);
  assert.throws(() => registry.register(trend));
  for (const [last, side] of [
    [30, 'long'],
    [10, 'short'],
  ]) {
    const data = candles([...Array(30).fill(20), last]);
    const context = {
      botId: 'b',
      strategyId: 'trend',
      symbol: 'BTC/USD',
      timeframe: '1m',
      candles: data,
      params: trend.defaultParams,
    };
    assert.equal(registry.evaluate('trend', context)[0].side, side);
    assert.throws(() =>
      registry.evaluate('trend', {
        ...context,
        params: { ...trend.defaultParams, fast: 99 },
      }),
    );
    assert.throws(() =>
      registry.evaluate('trend', { ...context, strategyId: 'other' }),
    );
  }
});
test('Donchian uses only preceding candles and requires ATR history', () => {
  const context = {
    botId: 'b',
    strategyId: 'donchian',
    symbol: 'BTC/USD',
    timeframe: '1m',
    params: { period: 3, atrPeriod: 2, atrMultiplier: 2 },
  };
  assert.deepEqual(
    donchian.evaluate({ ...context, candles: candles([10, 10]) }),
    [],
  );
  assert.equal(
    donchian.evaluate({ ...context, candles: candles([10, 10, 10, 14]) })[0]
      .side,
    'long',
  );
  assert.equal(
    donchian.evaluate({ ...context, candles: candles([10, 10, 10, 6]) })[0]
      .side,
    'short',
  );
});
test('capped grid and mean reversion emit signals within risk caps', () => {
  const base = candles([100, 101, 99, 100, 102, 98, 100]);
  const gridCtx = {
    botId: 'b',
    strategyId: 'grid',
    symbol: 'BTC/USD',
    timeframe: '1m',
    params: {
      lookback: 5,
      gridStepPercent: 2,
      maxGridLevels: 3,
      atrPeriod: 2,
      atrMultiplier: 2,
    },
  };
  assert.equal(
    grid.evaluate({
      ...gridCtx,
      candles: [...base, { time: 7, open: 97, high: 98, low: 96, close: 96, volume: 1 }],
    })[0].side,
    'long',
  );
  // Beyond maxGridLevels * gridStepPercent (6%) is capped
  assert.deepEqual(
    grid.evaluate({
      ...gridCtx,
      candles: [...base, { time: 7, open: 90, high: 91, low: 89, close: 90, volume: 1 }],
    }),
    [],
  );

  const mrCtx = {
    botId: 'b',
    strategyId: 'mean_reversion',
    symbol: 'BTC/USD',
    timeframe: '1m',
    params: { lookback: 5, zEntry: 1.5, atrPeriod: 2, atrMultiplier: 2 },
  };
  assert.equal(
    meanReversion.evaluate({
      ...mrCtx,
      candles: [...base, { time: 7, open: 96, high: 97, low: 94, close: 95, volume: 1 }],
    })[0].side,
    'long',
  );
});
