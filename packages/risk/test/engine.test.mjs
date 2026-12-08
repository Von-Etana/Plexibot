import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRisk, assessRisk } from '../src/engine.ts';
export const valid = {
  equity: 10000,
  dayStartEquity: 10000,
  dailyLossPercent: 3,
  riskPercent: 1,
  entry: 100,
  stop: 95,
  side: 'long',
  stepSize: 0.01,
  minNotional: 5,
  openTrades: 0,
  maxOpenTrades: 3,
  exposure: 0,
  maxExposure: 1000,
  correlatedExposure: 0,
  maxCorrelatedExposure: 1000,
  now: 1000,
  quoteTime: 1000,
  maxQuoteAgeMs: 100,
  bid: 100,
  ask: 100.01,
  maxSpreadBps: 10,
  exchangeErrors: 0,
  maxExchangeErrors: 3,
  platformKilled: false,
  userKilled: false,
  strategyKilled: false,
  botKilled: false,
};
test('risk gates fail closed for each reason', () => {
  for (const [change, reason] of [
    [{ equity: NaN }, 'INVALID_INPUT'],
    [{ platformKilled: true }, 'KILL_SWITCH'],
    [{ userKilled: true }, 'KILL_SWITCH'],
    [{ strategyKilled: true }, 'KILL_SWITCH'],
    [{ botKilled: true }, 'KILL_SWITCH'],
    [{ quoteTime: 1 }, 'STALE_DATA'],
    [{ quoteTime: 1001 }, 'STALE_DATA'],
    [{ ask: 99 }, 'ABNORMAL_SPREAD'],
    [{ ask: 110 }, 'ABNORMAL_SPREAD'],
    [{ exchangeErrors: 3 }, 'EXCHANGE_ERRORS'],
    [{ equity: 9700 }, 'DAILY_LOSS'],
    [{ openTrades: 3 }, 'MAX_OPEN_TRADES'],
    [{ stop: 101 }, 'INVALID_STOP'],
    [{ side: 'short', stop: 99 }, 'INVALID_STOP'],
    [{ exposure: 1000 }, 'EXPOSURE_LIMIT'],
    [{ correlatedExposure: 1000 }, 'EXPOSURE_LIMIT'],
  ])
    assert.deepEqual(evaluateRisk({ ...valid, ...change }), {
      approved: false,
      reason,
    });
  assert.equal(evaluateRisk(valid).quantity, 10);
  assert.equal(
    evaluateRisk({ ...valid, side: 'short', stop: 105 }).approved,
    true,
  );
});
test('audit failure prevents a decision being released for execution', async () => {
  const records = [];
  assert.equal(
    (
      await assessRisk('one', valid, {
        record: async (...args) => records.push(args),
      })
    ).approved,
    true,
  );
  assert.equal(records.length, 1);
  await assert.rejects(
    assessRisk('two', valid, {
      record: async () => {
        throw Error('offline');
      },
    }),
  );
});
