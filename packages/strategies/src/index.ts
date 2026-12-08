import { z } from 'zod';
import type { MarketContext, Signal, Strategy } from '@plexi/core/trading';
import { atr, ema } from './indicators.js';
export { atr } from './indicators.js';
export { managePosition, confirmPartial } from './management.js';
export { cezlsma, lrcutb, bbrsi, twoMaAos } from './forex.js';
export { memeMomentum, memeSniperPullback } from './solana.js';

const common = {
  atrPeriod: z.number().int().min(2).max(500),
  atrMultiplier: z.number().positive().max(20),
};
const trendSchema = z
  .object({
    ...common,
    fast: z.number().int().min(2).max(500),
    slow: z.number().int().min(3).max(1000),
  })
  .strict()
  .refine((p) => p.fast < p.slow);
const donchianSchema = z
  .object({ ...common, period: z.number().int().min(2).max(1000) })
  .strict();
const gridSchema = z
  .object({
    ...common,
    lookback: z.number().int().min(5).max(200),
    gridStepPercent: z.number().positive().max(10),
    maxGridLevels: z.number().int().min(1).max(10),
  })
  .strict();
const meanReversionSchema = z
  .object({
    ...common,
    lookback: z.number().int().min(5).max(200),
    zEntry: z.number().min(1).max(5),
  })
  .strict();
function signal(
  ctx: MarketContext,
  side: 'long' | 'short',
  distance: number,
): Signal[] {
  const last = ctx.candles.at(-1)!;
  const stop = last.close + (side === 'long' ? -distance : distance);
  if (stop <= 0 || distance <= 0) return [];
  return [
    { symbol: ctx.symbol, side, entry: last.close, stop, time: last.time },
  ];
}
export const trend: Strategy = {
  id: 'trend',
  name: 'EMA trend following',
  paramSchema: trendSchema,
  defaultParams: { fast: 10, slow: 30, atrPeriod: 14, atrMultiplier: 2 },
  evaluate(ctx) {
    const p = trendSchema.parse(ctx.params);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (!volatility || ctx.candles.length < p.slow + 1) return [];
    const closes = ctx.candles.map((c) => c.close);
    const fast = ema(closes, p.fast),
      slow = ema(closes, p.slow);
    if (fast.at(-2)! <= slow.at(-2)! && fast.at(-1)! > slow.at(-1)!)
      return signal(ctx, 'long', volatility * p.atrMultiplier);
    if (fast.at(-2)! >= slow.at(-2)! && fast.at(-1)! < slow.at(-1)!)
      return signal(ctx, 'short', volatility * p.atrMultiplier);
    return [];
  },
};
export const donchian: Strategy = {
  id: 'donchian',
  name: 'Donchian breakout',
  paramSchema: donchianSchema,
  defaultParams: { period: 20, atrPeriod: 14, atrMultiplier: 2 },
  evaluate(ctx) {
    const p = donchianSchema.parse(ctx.params);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (!volatility || ctx.candles.length < p.period + 1) return [];
    const previous = ctx.candles.slice(-p.period - 1, -1),
      last = ctx.candles.at(-1)!;
    if (last.close > Math.max(...previous.map((c) => c.high)))
      return signal(ctx, 'long', volatility * p.atrMultiplier);
    if (last.close < Math.min(...previous.map((c) => c.low)))
      return signal(ctx, 'short', volatility * p.atrMultiplier);
    return [];
  },
};
export const grid: Strategy = {
  id: 'grid',
  name: 'Capped grid / DCA',
  paramSchema: gridSchema,
  defaultParams: {
    lookback: 20,
    gridStepPercent: 1.5,
    maxGridLevels: 3,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = gridSchema.parse(ctx.params);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (!volatility || ctx.candles.length < p.lookback + 1) return [];
    const window = ctx.candles.slice(-p.lookback - 1, -1);
    const anchor =
      window.reduce((sum, c) => sum + c.close, 0) / window.length;
    const last = ctx.candles.at(-1)!;
    const step = p.gridStepPercent / 100;
    const maxOffset = step * p.maxGridLevels;
    const deviation = (last.close - anchor) / anchor;
    if (deviation <= -step && deviation >= -maxOffset)
      return signal(ctx, 'long', volatility * p.atrMultiplier);
    if (deviation >= step && deviation <= maxOffset)
      return signal(ctx, 'short', volatility * p.atrMultiplier);
    return [];
  },
};
export const meanReversion: Strategy = {
  id: 'mean_reversion',
  name: 'Mean reversion',
  paramSchema: meanReversionSchema,
  defaultParams: {
    lookback: 20,
    zEntry: 2,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = meanReversionSchema.parse(ctx.params);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (!volatility || ctx.candles.length < p.lookback + 1) return [];
    const window = ctx.candles.slice(-p.lookback - 1, -1);
    const mean = window.reduce((sum, c) => sum + c.close, 0) / window.length;
    const variance =
      window.reduce((sum, c) => sum + (c.close - mean) ** 2, 0) / window.length;
    const std = Math.sqrt(variance);
    if (std <= 0) return [];
    const last = ctx.candles.at(-1)!;
    const z = (last.close - mean) / std;
    if (z <= -p.zEntry)
      return signal(ctx, 'long', volatility * p.atrMultiplier);
    if (z >= p.zEntry)
      return signal(ctx, 'short', volatility * p.atrMultiplier);
    return [];
  },
};
