import type { Candle } from '@plexi/core/trading';

export function ema(values: number[], period: number): number[] {
  const result: number[] = [];
  if (values.length < period) return result;
  let value = values.slice(0, period).reduce((sum, n) => sum + n, 0) / period;
  result.push(value);
  for (const price of values.slice(period)) {
    value += (2 / (period + 1)) * (price - value);
    result.push(value);
  }
  return result;
}

export function atr(candles: Candle[], period: number): number | undefined {
  if (candles.length < period + 1) return undefined;
  const ranges = candles
    .slice(1)
    .map((c, i) =>
      Math.max(
        c.high - c.low,
        Math.abs(c.high - candles[i].close),
        Math.abs(c.low - candles[i].close),
      ),
    );
  let value = ranges.slice(0, period).reduce((sum, n) => sum + n, 0) / period;
  for (const range of ranges.slice(period))
    value = (value * (period - 1) + range) / period;
  return value;
}

export function atrSeries(candles: Candle[], period: number): number[] {
  if (candles.length < period + 1) return [];
  const ranges = candles
    .slice(1)
    .map((c, i) =>
      Math.max(
        c.high - c.low,
        Math.abs(c.high - candles[i].close),
        Math.abs(c.low - candles[i].close),
      ),
    );
  let value = ranges.slice(0, period).reduce((sum, n) => sum + n, 0) / period;
  const out = [value];
  for (const range of ranges.slice(period)) {
    value = (value * (period - 1) + range) / period;
    out.push(value);
  }
  return out;
}

export function heikinAshi(candles: Candle[]): Candle[] {
  if (candles.length === 0) return [];
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen =
      i === 0 ? (c.open + c.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    out.push({
      time: c.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: c.volume,
    });
  }
  return out;
}

export function lsma(values: number[], period: number): number[] {
  if (values.length < period || period < 2) return [];
  const out: number[] = [];
  const sumX = ((period - 1) * period) / 2;
  const sumX2 = ((period - 1) * period * (2 * period - 1)) / 6;
  const denom = period * sumX2 - sumX * sumX;
  for (let i = period - 1; i < values.length; i++) {
    let sumY = 0;
    let sumXY = 0;
    for (let j = 0; j < period; j++) {
      const y = values[i - period + 1 + j];
      sumY += y;
      sumXY += j * y;
    }
    const slope = (period * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / period;
    out.push(intercept + slope * (period - 1));
  }
  return out;
}

export function zlsma(values: number[], period: number): number[] {
  const first = lsma(values, period);
  const second = lsma(first, period);
  if (second.length === 0) return [];
  const offset = first.length - second.length;
  return second.map((val, i) => 2 * first[i + offset] - val);
}

export interface ChandelierPoint {
  direction: 1 | -1;
  longStop: number;
  shortStop: number;
}

export function chandelierExit(
  candles: Candle[],
  period: number,
  multiplier: number,
): ChandelierPoint[] {
  const atrs = atrSeries(candles, period);
  if (atrs.length === 0) return [];
  const out: ChandelierPoint[] = [];
  let prevLongStop = 0;
  let prevShortStop = 0;
  let direction: 1 | -1 = 1;
  for (let i = 0; i < atrs.length; i++) {
    const idx = i + period;
    const window = candles.slice(idx - period + 1, idx + 1);
    const highest = Math.max(...window.map((c) => c.high));
    const lowest = Math.min(...window.map((c) => c.low));
    const dist = atrs[i] * multiplier;
    let longStop = highest - dist;
    let shortStop = lowest + dist;
    if (i > 0) {
      const prevClose = candles[idx - 1].close;
      longStop = prevClose > prevLongStop ? Math.max(longStop, prevLongStop) : longStop;
      shortStop = prevClose < prevShortStop ? Math.min(shortStop, prevShortStop) : shortStop;
      const close = candles[idx].close;
      if (close > prevShortStop) direction = 1;
      else if (close < prevLongStop) direction = -1;
    }
    prevLongStop = longStop;
    prevShortStop = shortStop;
    out.push({ direction, longStop, shortStop });
  }
  return out;
}

export interface UtBotPoint {
  trail: number;
  position: 1 | -1;
}

export function utBot(
  candles: Candle[],
  atrPeriod: number,
  sensitivity: number,
): UtBotPoint[] {
  const atrs = atrSeries(candles, atrPeriod);
  if (atrs.length === 0) return [];
  const out: UtBotPoint[] = [];
  let trail = 0;
  let position: 1 | -1 = 1;
  for (let i = 0; i < atrs.length; i++) {
    const idx = i + atrPeriod;
    const src = candles[idx].close;
    const prevSrc = candles[idx - 1].close;
    const nLoss = sensitivity * atrs[i];
    const prevTrail = trail;
    if (i === 0) {
      trail = src - nLoss;
      position = 1;
    } else if (src > prevTrail && prevSrc > prevTrail) {
      trail = Math.max(prevTrail, src - nLoss);
    } else if (src < prevTrail && prevSrc < prevTrail) {
      trail = Math.min(prevTrail, src + nLoss);
    } else if (src > prevTrail) {
      trail = src - nLoss;
    } else {
      trail = src + nLoss;
    }
    if (i > 0) {
      if (prevSrc <= prevTrail && src > prevTrail) position = 1;
      else if (prevSrc >= prevTrail && src < prevTrail) position = -1;
    }
    out.push({ trail, position });
  }
  return out;
}

export function rsi(values: number[], period: number): number[] {
  if (values.length < period + 1) return [];
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  const toRsi = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  const out = [toRsi(avgGain, avgLoss)];
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out.push(toRsi(avgGain, avgLoss));
  }
  return out;
}

export interface BollingerPoint {
  middle: number;
  upper: number;
  lower: number;
}

export function bollingerBands(
  values: number[],
  period: number,
  stdDev: number,
): BollingerPoint[] {
  if (values.length < period) return [];
  const out: BollingerPoint[] = [];
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const variance =
      slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    out.push({
      middle: mean,
      upper: mean + sd * stdDev,
      lower: mean - sd * stdDev,
    });
  }
  return out;
}

export interface AndeanPoint {
  bull: number;
  bear: number;
  signal: number;
}

export function andeanOscillator(
  candles: Candle[],
  period: number,
  signalPeriod: number,
): AndeanPoint[] {
  if (candles.length < period) return [];
  const alpha = 2 / (period + 1);
  const sigAlpha = 2 / (signalPeriod + 1);
  let up1 = candles[0].close;
  let up2 = candles[0].close ** 2;
  let dn1 = candles[0].close;
  let dn2 = candles[0].close ** 2;
  let sig = 0;
  const out: AndeanPoint[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i].close;
    const o = candles[i].open;
    const c2 = c * c;
    const o2 = o * o;
    up1 = Math.max(c, o, up1 - (up1 - c) * alpha);
    up2 = Math.max(c2, o2, up2 - (up2 - c2) * alpha);
    dn1 = Math.min(c, o, dn1 + (c - dn1) * alpha);
    dn2 = Math.min(c2, o2, dn2 + (c2 - dn2) * alpha);
    const bull = Math.sqrt(Math.max(0, dn2 - dn1 * dn1));
    const bear = Math.sqrt(Math.max(0, up2 - up1 * up1));
    const maxVal = Math.max(bull, bear);
    sig = i === 0 ? maxVal : sig + sigAlpha * (maxVal - sig);
    out.push({ bull, bear, signal: sig });
  }
  return out;
}
