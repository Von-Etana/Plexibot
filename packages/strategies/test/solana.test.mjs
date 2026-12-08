import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memeMomentum, memeSniperPullback } from '../src/index.ts';

test('memeMomentum fires on volume spike breakout and ignores low-volume breakouts', () => {
  const base = Array.from({ length: 12 }, (_, i) => ({
    time: i * 60_000,
    open: 1.0,
    high: 1.05,
    low: 0.95,
    close: 1.0,
    volume: 1000,
  }));

  const lowVol = [
    ...base,
    { time: 12 * 60_000, open: 1.01, high: 1.15, low: 1.0, close: 1.12, volume: 1200 },
  ];
  assert.deepEqual(
    memeMomentum.evaluate({
      botId: 'b1',
      strategyId: 'meme_momentum',
      symbol: 'BONK/SOL',
      timeframe: '1m',
      candles: lowVol,
      params: memeMomentum.defaultParams,
    }),
    [],
  );

  const spike = [
    ...base,
    { time: 12 * 60_000, open: 1.01, high: 1.16, low: 1.0, close: 1.14, volume: 4500 },
  ];
  const sig = memeMomentum.evaluate({
    botId: 'b1',
    strategyId: 'meme_momentum',
    symbol: 'BONK/SOL',
    timeframe: '1m',
    candles: spike,
    params: memeMomentum.defaultParams,
  });
  assert.equal(sig.length, 1);
  assert.equal(sig[0].side, 'long');
  assert.ok(sig[0].stop < sig[0].entry);
});

test('memeSniperPullback fires on uptrend RSI dip recovery', () => {
  // Steady uptrend, brief dip, then bullish recovery candle
  const prices = [
    ...Array.from({ length: 22 }, (_, i) => 10 + i * 0.6),
    21.8,
    20.9,
    19.8,
    18.9,
    18.2,
    23.4,
  ];
  const candles = prices.map((close, i) => {
    const open = i === prices.length - 1 ? 18.5 : close - 0.1;
    return {
      time: i * 60_000,
      open,
      high: Math.max(open, close) + 0.3,
      low: Math.min(open, close) - 0.3,
      close,
      volume: 2000,
    };
  });

  const sig = memeSniperPullback.evaluate({
    botId: 'b2',
    strategyId: 'meme_sniper_pullback',
    symbol: 'WIF/SOL',
    timeframe: '5m',
    candles,
    params: memeSniperPullback.defaultParams,
  });
  assert.equal(sig.length, 1);
  assert.equal(sig[0].side, 'long');
  assert.ok(sig[0].stop < sig[0].entry);
});
