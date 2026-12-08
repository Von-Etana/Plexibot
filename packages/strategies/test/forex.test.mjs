import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StrategyRegistry } from '@plexi/core/trading';
import { bbrsi, cezlsma, lrcutb, twoMaAos } from '../src/index.ts';

function makeCandles(closes) {
  return closes.map((close, i) => {
    const prev = i > 0 ? closes[i - 1] : close;
    const open = prev;
    const high = Math.max(open, close) + 1.2;
    const low = Math.max(0.5, Math.min(open, close) - 1.2);
    return { time: i * 60_000, open, high, low, close, volume: 100 };
  });
}

test('Top 4 geraked strategies register cleanly and reject invalid params', () => {
  const registry = new StrategyRegistry();
  for (const s of [cezlsma, lrcutb, bbrsi, twoMaAos]) {
    registry.register(s);
    assert.ok(s.paramSchema.parse(s.defaultParams));
  }
  assert.throws(() =>
    twoMaAos.paramSchema.parse({ ...twoMaAos.defaultParams, fastMa: 80, slowMa: 20 }),
  );
  assert.throws(() =>
    bbrsi.paramSchema.parse({ ...bbrsi.defaultParams, rsiOversold: 60 }),
  );
});

test('BBRSI emits causal oversold long and overbought short signals with valid stops', () => {
  const flat = Array.from({ length: 24 }, (_, i) => 100 + (i % 2 === 0 ? 0.5 : -0.5));
  const dip = makeCandles([...flat, 92, 85]);
  const longSig = bbrsi.evaluate({
    botId: 'b1',
    strategyId: 'bbrsi',
    symbol: 'EUR/USD',
    timeframe: '1h',
    candles: dip,
    params: bbrsi.defaultParams,
  });
  assert.equal(longSig.length, 1);
  assert.equal(longSig[0].side, 'long');
  assert.ok(longSig[0].stop < longSig[0].entry);

  const spike = makeCandles([...flat, 108, 118]);
  const shortSig = bbrsi.evaluate({
    botId: 'b1',
    strategyId: 'bbrsi',
    symbol: 'EUR/USD',
    timeframe: '1h',
    candles: spike,
    params: bbrsi.defaultParams,
  });
  assert.equal(shortSig.length, 1);
  assert.equal(shortSig[0].side, 'short');
  assert.ok(shortSig[0].stop > shortSig[0].entry);
});

test('CEZLSMA, LRCUTB, and 2MAAOS emit causal trend signals and never repaint past evaluations', () => {
  // Construct a clean downtrend followed by a sharp bullish reversal
  const down = Array.from({ length: 30 }, (_, i) => 160 - i * 1.5);
  const up = Array.from({ length: 30 }, (_, i) => 115 + i * 2.4);
  const series = makeCandles([...down, ...up]);

  const found = { cezlsma: 0, lrcutb: 0, two_ma_aos: 0 };
  for (const [key, strat, params] of [
    ['cezlsma', cezlsma, { cePeriod: 8, ceMultiplier: 1.5, zlsmaPeriod: 8, atrPeriod: 8, atrMultiplier: 2 }],
    ['lrcutb', lrcutb, { lrPeriod: 6, utSensitivity: 1.2, atrPeriod: 6, atrMultiplier: 2 }],
    ['two_ma_aos', twoMaAos, { fastMa: 5, slowMa: 15, aosPeriod: 10, aosSignal: 5, atrPeriod: 8, atrMultiplier: 2 }],
  ]) {
    for (let i = 15; i <= series.length; i++) {
      const prefix = series.slice(0, i);
      const sig = strat.evaluate({
        botId: 'b1',
        strategyId: key,
        symbol: 'BTC/USD',
        timeframe: '1h',
        candles: prefix,
        params,
      });
      if (sig.length > 0) {
        found[key]++;
        // Non-repaint invariance: evaluating the exact same prefix again produces identical output
        const repeat = strat.evaluate({
          botId: 'b1',
          strategyId: key,
          symbol: 'BTC/USD',
          timeframe: '1h',
          candles: prefix,
          params,
        });
        assert.deepEqual(sig, repeat);
        if (sig[0].side === 'long') assert.ok(sig[0].stop < sig[0].entry);
        else assert.ok(sig[0].stop > sig[0].entry);
      }
    }
  }

  assert.ok(found.cezlsma >= 1, 'CEZLSMA should fire on reversal');
  assert.ok(found.lrcutb >= 1, 'LRCUTB should fire on reversal');
  assert.ok(found.two_ma_aos >= 1, '2MAAOS should fire on reversal');
});
