import { z } from 'zod';
import type { RiskDecision } from '@plexi/core/trading';
import { sizePosition } from './sizing.js';

const positive = z.number().positive();
const nonnegative = z.number().nonnegative();
export const riskSchema = z.object({
  equity: positive,
  dayStartEquity: positive,
  dailyLossPercent: positive.max(100),
  riskPercent: positive.max(100),
  entry: positive,
  stop: positive,
  side: z.enum(['long', 'short']),
  stepSize: positive,
  minNotional: nonnegative,
  openTrades: nonnegative.int(),
  maxOpenTrades: positive.int(),
  exposure: nonnegative,
  maxExposure: positive,
  correlatedExposure: nonnegative,
  maxCorrelatedExposure: positive,
  now: nonnegative,
  quoteTime: nonnegative,
  maxQuoteAgeMs: positive,
  bid: positive,
  ask: positive,
  maxSpreadBps: nonnegative,
  exchangeErrors: nonnegative.int(),
  maxExchangeErrors: positive.int(),
  platformKilled: z.boolean(),
  userKilled: z.boolean(),
  strategyKilled: z.boolean(),
  botKilled: z.boolean(),
});
export type RiskInput = z.infer<typeof riskSchema>;
export type { RiskDecision } from '@plexi/core/trading';

export function evaluateRisk(value: unknown): RiskDecision {
  const parsed = riskSchema.safeParse(value);
  if (!parsed.success) return { approved: false, reason: 'INVALID_INPUT' };
  const input = parsed.data;
  const reject = (reason: string): RiskDecision => ({
    approved: false,
    reason,
  });
  if (
    input.platformKilled ||
    input.userKilled ||
    input.strategyKilled ||
    input.botKilled
  )
    return reject('KILL_SWITCH');
  if (
    input.now < input.quoteTime ||
    input.now - input.quoteTime > input.maxQuoteAgeMs
  )
    return reject('STALE_DATA');
  if (
    input.ask < input.bid ||
    ((input.ask - input.bid) / input.bid) * 10000 > input.maxSpreadBps
  )
    return reject('ABNORMAL_SPREAD');
  if (input.exchangeErrors >= input.maxExchangeErrors)
    return reject('EXCHANGE_ERRORS');
  if (
    ((input.dayStartEquity - input.equity) / input.dayStartEquity) * 100 >=
    input.dailyLossPercent
  )
    return reject('DAILY_LOSS');
  if (input.openTrades >= input.maxOpenTrades) return reject('MAX_OPEN_TRADES');
  if (
    input.side === 'long'
      ? input.stop >= input.entry
      : input.stop <= input.entry
  )
    return reject('INVALID_STOP');
  const remainingExposure = Math.min(
    input.maxExposure - input.exposure,
    input.maxCorrelatedExposure - input.correlatedExposure,
  );
  if (remainingExposure <= 0) return reject('EXPOSURE_LIMIT');
  return sizePosition({ ...input, remainingExposure });
}

export interface RiskAudit {
  record(key: string, input: unknown, decision: RiskDecision): Promise<void>;
}
export async function assessRisk(
  key: string,
  input: unknown,
  audit: RiskAudit,
): Promise<RiskDecision> {
  const decision = evaluateRisk(input);
  await audit.record(key, input, decision);
  return decision;
}
