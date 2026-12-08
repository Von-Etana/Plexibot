import { z } from 'zod';
import type { MarketContext, Signal, Strategy } from '@plexi/core/trading';
import { atr, ema, rsi } from './indicators.js';

const common = {
  atrPeriod: z.number().int().min(2).max(500),
  atrMultiplier: z.number().positive().max(20),
};

function longSignal(ctx: MarketContext, distance: number): Signal[] {
  const last = ctx.candles.at(-1)!;
  const stop = last.close - distance;
  if (stop <= 0 || distance <= 0) return [];
  return [
    { symbol: ctx.symbol, side: 'long', entry: last.close, stop, time: last.time },
  ];
}

const memeMomentumSchema = z
  .object({
    ...common,
    lookback: z.number().int().min(3).max(200),
    volumeMultiplier: z.number().min(1.1).max(20),
  })
  .strict();

export const memeMomentum: Strategy = {
  id: 'meme_momentum',
  name: 'Solana Meme Volume Breakout',
  paramSchema: memeMomentumSchema,
  defaultParams: {
    lookback: 12,
    volumeMultiplier: 2.5,
    atrPeriod: 10,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = memeMomentumSchema.parse(ctx.params);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (!volatility || ctx.candles.length < p.lookback + 1) return [];
    const previous = ctx.candles.slice(-p.lookback - 1, -1);
    const last = ctx.candles.at(-1)!;
    const avgVolume =
      previous.reduce((sum, c) => sum + c.volume, 0) / previous.length;
    const prevHigh = Math.max(...previous.map((c) => c.high));
    if (
      avgVolume > 0 &&
      last.volume >= avgVolume * p.volumeMultiplier &&
      last.close > prevHigh
    ) {
      return longSignal(ctx, volatility * p.atrMultiplier);
    }
    return [];
  },
};

const memePullbackSchema = z
  .object({
    ...common,
    fastEma: z.number().int().min(2).max(100),
    slowEma: z.number().int().min(5).max(300),
    rsiPeriod: z.number().int().min(2).max(100),
    rsiPullbackMax: z.number().min(25).max(65),
  })
  .strict()
  .refine((p) => p.fastEma < p.slowEma);

export const memeSniperPullback: Strategy = {
  id: 'meme_sniper_pullback',
  name: 'Solana Meme Sniper Pullback',
  paramSchema: memePullbackSchema,
  defaultParams: {
    fastEma: 8,
    slowEma: 21,
    rsiPeriod: 10,
    rsiPullbackMax: 50,
    atrPeriod: 10,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = memePullbackSchema.parse(ctx.params);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (!volatility || ctx.candles.length < p.slowEma + 2) return [];
    const closes = ctx.candles.map((c) => c.close);
    const fast = ema(closes, p.fastEma);
    const slow = ema(closes, p.slowEma);
    const r = rsi(closes, p.rsiPeriod);
    if (fast.length < 2 || slow.length < 2 || r.length < 2) return [];
    const last = ctx.candles.at(-1)!;
    const prevRsi = r.at(-2)!;
    const trendUp = fast.at(-1)! > slow.at(-1)!;
    const pulledBack = prevRsi <= p.rsiPullbackMax;
    const bounced = last.close > last.open && last.close > fast.at(-1)!;
    if (trendUp && pulledBack && bounced) {
      return longSignal(ctx, volatility * p.atrMultiplier);
    }
    return [];
  },
};
