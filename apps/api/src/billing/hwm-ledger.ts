import { createHash } from 'node:crypto';

export interface HwmInput {
  userId: string;
  periodEnd: string;
  previousHwm: number;
  endingEquity: number;
  cumulativeNetFlows: number;
  commissionRate: number;
  prevHash: string;
}

export interface HwmCalculationResult {
  previousHwm: number;
  endingEquity: number;
  cumulativeNetFlows: number;
  adjustedEquity: number;
  profitAboveHwm: number;
  newHwm: number;
  commissionRate: number;
  fee: number;
  prevHash: string;
  entryHash: string;
}

export function hashLedgerEntry(payload: {
  prevHash: string;
  userId: string;
  periodEnd: string;
  previousHwm: number;
  endingEquity: number;
  cumulativeNetFlows: number;
  profitAboveHwm: number;
  fee: number;
}): string {
  const canonical = [
    payload.prevHash,
    payload.userId,
    payload.periodEnd,
    payload.previousHwm.toFixed(4),
    payload.endingEquity.toFixed(4),
    payload.cumulativeNetFlows.toFixed(4),
    payload.profitAboveHwm.toFixed(4),
    payload.fee.toFixed(2),
  ].join('|');
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Pure, deposit/withdrawal-neutral High-Water-Mark commission calculation.
 */
export function calculateHwmCommission(input: HwmInput): HwmCalculationResult {
  const adjustedEquity = Number(
    (input.endingEquity - input.cumulativeNetFlows).toFixed(4),
  );
  const profitAboveHwm = Number(
    Math.max(0, adjustedEquity - input.previousHwm).toFixed(4),
  );
  const newHwm = Number(Math.max(input.previousHwm, adjustedEquity).toFixed(4));
  const fee = Number((profitAboveHwm * input.commissionRate).toFixed(2));
  const entryHash = hashLedgerEntry({
    prevHash: input.prevHash,
    userId: input.userId,
    periodEnd: input.periodEnd,
    previousHwm: input.previousHwm,
    endingEquity: input.endingEquity,
    cumulativeNetFlows: input.cumulativeNetFlows,
    profitAboveHwm,
    fee,
  });

  return {
    previousHwm: input.previousHwm,
    endingEquity: input.endingEquity,
    cumulativeNetFlows: input.cumulativeNetFlows,
    adjustedEquity,
    profitAboveHwm,
    newHwm,
    commissionRate: input.commissionRate,
    fee,
    prevHash: input.prevHash,
    entryHash,
  };
}

export function verifyLedgerChain(
  entries: Array<{
    userId: string;
    periodEnd: string;
    previousHwm: number;
    endingEquity: number;
    cumulativeNetFlows: number;
    profitAboveHwm: number;
    fee: number;
    prevHash: string;
    entryHash: string;
  }>,
): boolean {
  let expectedPrev = 'GENESIS';
  for (const e of entries) {
    if (e.prevHash !== expectedPrev) return false;
    const recomputed = hashLedgerEntry({
      prevHash: e.prevHash,
      userId: e.userId,
      periodEnd: e.periodEnd,
      previousHwm: e.previousHwm,
      endingEquity: e.endingEquity,
      cumulativeNetFlows: e.cumulativeNetFlows,
      profitAboveHwm: e.profitAboveHwm,
      fee: e.fee,
    });
    if (recomputed !== e.entryHash) return false;
    expectedPrev = e.entryHash;
  }
  return true;
}
