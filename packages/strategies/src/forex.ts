/**
 * Causal TypeScript ports of the top 4 strategies from geraked/metatrader5 (MIT License).
 * Original MQL5 concepts: https://github.com/geraked/metatrader5
 *
 * All grid/martingale recovery mechanics are intentionally omitted so every
 * emitted Signal is strictly bounded by @plexi/risk and managePosition().
 */
import { z } from 'zod';
import type { MarketContext, Signal, Strategy } from '@plexi/core/trading';
import {
  andeanOscillator,
  atr,
  bollingerBands,
  chandelierExit,
  ema,
  heikinAshi,
  lsma,
  rsi,
  utBot,
  zlsma,
} from './indicators.js';

const common = {
  atrPeriod: z.number().int().min(2).max(500),
  atrMultiplier: z.number().positive().max(20),
};

function emitSignal(
  ctx: MarketContext,
  side: 'long' | 'short',
  stop: number,
): Signal[] {
  const last = ctx.candles.at(-1)!;
  const validLong = side === 'long' && stop > 0 && stop < last.close;
  const validShort = side === 'short' && stop > last.close;
  if (!validLong && !validShort) return [];
  return [
    { symbol: ctx.symbol, side, entry: last.close, stop, time: last.time },
  ];
}

// 1. CEZLSMA — Chandelier Exit + ZLSMA on Heikin Ashi (Efficiency Rank #1)
const cezlsmaSchema = z
  .object({
    ...common,
    cePeriod: z.number().int().min(2).max(200),
    ceMultiplier: z.number().positive().max(10),
    zlsmaPeriod: z.number().int().min(5).max(200),
  })
  .strict();

export const cezlsma: Strategy = {
  id: 'cezlsma',
  name: 'CEZLSMA (Chandelier + ZLSMA)',
  paramSchema: cezlsmaSchema,
  defaultParams: {
    cePeriod: 22,
    ceMultiplier: 3,
    zlsmaPeriod: 32,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = cezlsmaSchema.parse(ctx.params);
    const ha = heikinAshi(ctx.candles);
    const ce = chandelierExit(ha, p.cePeriod, p.ceMultiplier);
    const zl = zlsma(
      ha.map((c) => c.close),
      p.zlsmaPeriod,
    );
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (ce.length < 2 || zl.length < 2 || !volatility) return [];
    const prevCe = ce.at(-2)!;
    const currCe = ce.at(-1)!;
    const prevZl = zl.at(-2)!;
    const currZl = zl.at(-1)!;
    const prevHa = ha.at(-2)!;
    const lastHa = ha.at(-1)!;
    const last = ctx.candles.at(-1)!;
    const bullFlip = prevCe.direction === -1 && currCe.direction === 1 && lastHa.close > currZl;
    const bullCross = currCe.direction === 1 && prevHa.close <= prevZl && lastHa.close > currZl;
    if (bullFlip || bullCross) {
      const stop = Math.min(currCe.longStop, last.close - volatility * p.atrMultiplier);
      return emitSignal(ctx, 'long', stop);
    }
    const bearFlip = prevCe.direction === 1 && currCe.direction === -1 && lastHa.close < currZl;
    const bearCross = currCe.direction === -1 && prevHa.close >= prevZl && lastHa.close < currZl;
    if (bearFlip || bearCross) {
      const stop = Math.max(currCe.shortStop, last.close + volatility * p.atrMultiplier);
      return emitSignal(ctx, 'short', stop);
    }
    return [];
  },
};

// 2. LRCUTB — Linear Regression Candles + UT Bot Alerts (Efficiency Rank #2)
const lrcutbSchema = z
  .object({
    ...common,
    lrPeriod: z.number().int().min(3).max(200),
    utSensitivity: z.number().positive().max(10),
  })
  .strict();

export const lrcutb: Strategy = {
  id: 'lrcutb',
  name: 'LRCUTB (LinReg + UT Bot)',
  paramSchema: lrcutbSchema,
  defaultParams: {
    lrPeriod: 11,
    utSensitivity: 2,
    atrPeriod: 10,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = lrcutbSchema.parse(ctx.params);
    const closes = ctx.candles.map((c) => c.close);
    const opens = ctx.candles.map((c) => c.open);
    const lrClose = lsma(closes, p.lrPeriod);
    const lrOpen = lsma(opens, p.lrPeriod);
    const ut = utBot(ctx.candles, p.atrPeriod, p.utSensitivity);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (lrClose.length < 1 || lrOpen.length < 1 || ut.length < 2 || !volatility)
      return [];
    const prevUt = ut.at(-2)!;
    const currUt = ut.at(-1)!;
    const isLrBull = lrClose.at(-1)! > lrOpen.at(-1)!;
    const isLrBear = lrClose.at(-1)! < lrOpen.at(-1)!;
    const last = ctx.candles.at(-1)!;
    if (prevUt.position === -1 && currUt.position === 1 && isLrBull) {
      const stop = Math.min(currUt.trail, last.close - volatility * p.atrMultiplier);
      return emitSignal(ctx, 'long', stop);
    }
    if (prevUt.position === 1 && currUt.position === -1 && isLrBear) {
      const stop = Math.max(currUt.trail, last.close + volatility * p.atrMultiplier);
      return emitSignal(ctx, 'short', stop);
    }
    return [];
  },
};

// 3. BBRSI — Bollinger Bands + RSI Mean Reversion (Efficiency Rank #3)
const bbrsiSchema = z
  .object({
    ...common,
    bbPeriod: z.number().int().min(5).max(200),
    bbStdDev: z.number().positive().max(5),
    rsiPeriod: z.number().int().min(2).max(100),
    rsiOversold: z.number().min(5).max(45),
    rsiOverbought: z.number().min(55).max(95),
  })
  .strict();

export const bbrsi: Strategy = {
  id: 'bbrsi',
  name: 'BBRSI (Bollinger + RSI)',
  paramSchema: bbrsiSchema,
  defaultParams: {
    bbPeriod: 20,
    bbStdDev: 2,
    rsiPeriod: 14,
    rsiOversold: 30,
    rsiOverbought: 70,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = bbrsiSchema.parse(ctx.params);
    const closes = ctx.candles.map((c) => c.close);
    const bb = bollingerBands(closes, p.bbPeriod, p.bbStdDev);
    const r = rsi(closes, p.rsiPeriod);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (bb.length < 1 || r.length < 1 || !volatility) return [];
    const band = bb.at(-1)!;
    const currRsi = r.at(-1)!;
    const last = ctx.candles.at(-1)!;
    if (last.close <= band.lower && currRsi <= p.rsiOversold) {
      return emitSignal(ctx, 'long', last.close - volatility * p.atrMultiplier);
    }
    if (last.close >= band.upper && currRsi >= p.rsiOverbought) {
      return emitSignal(ctx, 'short', last.close + volatility * p.atrMultiplier);
    }
    return [];
  },
};

// 4. 2MAAOS — Dual Moving Averages + Andean Oscillator (Efficiency Rank #4)
const twoMaAosSchema = z
  .object({
    ...common,
    fastMa: z.number().int().min(2).max(200),
    slowMa: z.number().int().min(5).max(500),
    aosPeriod: z.number().int().min(5).max(200),
    aosSignal: z.number().int().min(2).max(100),
  })
  .strict()
  .refine((p) => p.fastMa < p.slowMa);

export const twoMaAos: Strategy = {
  id: 'two_ma_aos',
  name: '2MAAOS (Dual MA + Andean)',
  paramSchema: twoMaAosSchema,
  defaultParams: {
    fastMa: 20,
    slowMa: 50,
    aosPeriod: 50,
    aosSignal: 9,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  evaluate(ctx) {
    const p = twoMaAosSchema.parse(ctx.params);
    const closes = ctx.candles.map((c) => c.close);
    const fast = ema(closes, p.fastMa);
    const slow = ema(closes, p.slowMa);
    const aos = andeanOscillator(ctx.candles, p.aosPeriod, p.aosSignal);
    const volatility = atr(ctx.candles, p.atrPeriod);
    if (fast.length < 2 || slow.length < 2 || aos.length < 2 || !volatility)
      return [];
    const prevAos = aos.at(-2)!;
    const currAos = aos.at(-1)!;
    const prevFast = fast.at(-2)!;
    const currFast = fast.at(-1)!;
    const prevSlow = slow.at(-2)!;
    const currSlow = slow.at(-1)!;
    const last = ctx.candles.at(-1)!;
    const aosBullCross = prevAos.bull <= prevAos.bear && currAos.bull > currAos.bear;
    const maBullCross = prevFast <= prevSlow && currFast > currSlow;
    if ((currFast > currSlow && aosBullCross) || (currAos.bull > currAos.bear && maBullCross)) {
      return emitSignal(ctx, 'long', last.close - volatility * p.atrMultiplier);
    }
    const aosBearCross = prevAos.bear <= prevAos.bull && currAos.bear > currAos.bull;
    const maBearCross = prevFast >= prevSlow && currFast < currSlow;
    if ((currFast < currSlow && aosBearCross) || (currAos.bear > currAos.bull && maBearCross)) {
      return emitSignal(ctx, 'short', last.close + volatility * p.atrMultiplier);
    }
    return [];
  },
};
