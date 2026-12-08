export interface SizingInput {
  equity: number;
  riskPercent: number;
  entry: number;
  stop: number;
  stepSize: number;
  minNotional: number;
  remainingExposure: number;
}

export type SizingDecision =
  | { approved: true; quantity: number; riskAmount: number }
  | { approved: false; reason: 'INVALID_INPUT' | 'MIN_NOTIONAL' };

/** Floors exposure and loss budgets to the venue's quantity increment. */
export function sizePosition(input: SizingInput): SizingDecision {
  const {
    equity,
    riskPercent,
    entry,
    stop,
    stepSize,
    minNotional,
    remainingExposure,
  } = input;
  if (
    ![
      equity,
      riskPercent,
      entry,
      stop,
      stepSize,
      minNotional,
      remainingExposure,
    ].every(Number.isFinite) ||
    equity <= 0 ||
    riskPercent <= 0 ||
    riskPercent > 100 ||
    entry <= 0 ||
    stop <= 0 ||
    entry === stop ||
    stepSize <= 0 ||
    minNotional < 0 ||
    remainingExposure < 0
  )
    return { approved: false, reason: 'INVALID_INPUT' };
  const distance = Math.abs(entry - stop);
  const budget = equity * (riskPercent / 100);
  const limit = Math.min(budget / distance, remainingExposure / entry);
  const steps = Math.floor(limit / stepSize);
  let quantity = steps * stepSize;
  // Floating point multiplication must never round a quantity above its cap.
  if (quantity > limit) quantity = Math.max(0, steps - 1) * stepSize;
  if (quantity <= 0 || quantity * entry < minNotional) {
    return { approved: false, reason: 'MIN_NOTIONAL' };
  }
  return { approved: true, quantity, riskAmount: quantity * distance };
}
