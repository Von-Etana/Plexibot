import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sizePosition } from '../src/sizing.ts';

const input = {
  equity: 10000,
  riskPercent: 1,
  entry: 100,
  stop: 95,
  stepSize: 0.01,
  minNotional: 5,
  remainingExposure: 1000,
};
test('sizes both directions within the risk and exposure limits', () => {
  for (const stop of [95, 105]) {
    const result = sizePosition({ ...input, stop });
    assert.equal(result.approved, true);
    assert.equal(result.quantity, 10);
    assert.equal(result.riskAmount, 50);
  }
});
test('rejects invalid and insufficient budgets', () => {
  for (const change of [
    { entry: NaN },
    { stop: 100 },
    { stepSize: 0 },
    { riskPercent: 101 },
  ]) {
    assert.deepEqual(sizePosition({ ...input, ...change }), {
      approved: false,
      reason: 'INVALID_INPUT',
    });
  }
  assert.deepEqual(sizePosition({ ...input, remainingExposure: 1 }), {
    approved: false,
    reason: 'MIN_NOTIONAL',
  });
});
