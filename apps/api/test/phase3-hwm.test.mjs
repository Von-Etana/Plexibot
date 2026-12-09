import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateHwmCommission,
  verifyLedgerChain,
} from '../src/billing/hwm-ledger.ts';

test('HWM commission: zero fee on losses, zero fee on deposits, no double charge, and recovery math', () => {
  const userId = 'u1';
  const rate = 0.1;

  // Period 1: Start $10,000, user deposits $5,000, $0 trading P&L -> ending $15,000 -> fee $0
  const p1 = calculateHwmCommission({
    userId,
    periodEnd: '2026-01-31',
    previousHwm: 10000,
    endingEquity: 15000,
    cumulativeNetFlows: 5000,
    commissionRate: rate,
    prevHash: 'GENESIS',
  });
  assert.equal(p1.adjustedEquity, 10000);
  assert.equal(p1.profitAboveHwm, 0);
  assert.equal(p1.fee, 0);
  assert.equal(p1.newHwm, 10000);

  // Period 2: Trading loses $2,000 -> ending $13,000 -> fee $0, HWM stays $10,000
  const p2 = calculateHwmCommission({
    userId,
    periodEnd: '2026-02-28',
    previousHwm: p1.newHwm,
    endingEquity: 13000,
    cumulativeNetFlows: 5000,
    commissionRate: rate,
    prevHash: p1.entryHash,
  });
  assert.equal(p2.adjustedEquity, 8000);
  assert.equal(p2.fee, 0);
  assert.equal(p2.newHwm, 10000);

  // Period 3: Recovers to $17,000 ($12,000 adjusted) -> new profit $2,000 -> fee $200
  const p3 = calculateHwmCommission({
    userId,
    periodEnd: '2026-03-31',
    previousHwm: p2.newHwm,
    endingEquity: 17000,
    cumulativeNetFlows: 5000,
    commissionRate: rate,
    prevHash: p2.entryHash,
  });
  assert.equal(p3.adjustedEquity, 12000);
  assert.equal(p3.profitAboveHwm, 2000);
  assert.equal(p3.fee, 200);
  assert.equal(p3.newHwm, 12000);

  // Period 4: Flat at $17,000 -> no double charge
  const p4 = calculateHwmCommission({
    userId,
    periodEnd: '2026-04-30',
    previousHwm: p3.newHwm,
    endingEquity: 17000,
    cumulativeNetFlows: 5000,
    commissionRate: rate,
    prevHash: p3.entryHash,
  });
  assert.equal(p4.fee, 0);

  // Period 5: User withdraws $3,000 (net flows $2,000), equity drops to $14,000 -> adjusted still $12,000 -> fee $0
  const p5 = calculateHwmCommission({
    userId,
    periodEnd: '2026-05-31',
    previousHwm: p4.newHwm,
    endingEquity: 14000,
    cumulativeNetFlows: 2000,
    commissionRate: rate,
    prevHash: p4.entryHash,
  });
  assert.equal(p5.adjustedEquity, 12000);
  assert.equal(p5.fee, 0);

  const periodEnds = ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'];
  const chain = [p1, p2, p3, p4, p5].map((p, i) => ({
    userId,
    periodEnd: periodEnds[i],
    previousHigh: p.previousHwm,
    ...p,
  }));
  assert.equal(verifyLedgerChain(chain), true);

  // Tampering breaks verification
  const tampered = chain.map((c, i) => (i === 2 ? { ...c, fee: 0 } : c));
  assert.equal(verifyLedgerChain(tampered), false);
});

test('HWM property invariant across 50 random deposit/withdrawal/PnL sequences', () => {
  let prevHwm = 10000;
  let equity = 10000;
  let netFlows = 0;
  let prevHash = 'GENESIS';
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 50; i++) {
    const flow = (rand() - 0.45) * 2000;
    if (equity + flow > 1000) {
      netFlows += flow;
      equity += flow;
    }
    const pnl = (rand() - 0.45) * 3000;
    equity = Math.max(500, equity + pnl);
    const res = calculateHwmCommission({
      userId: 'prop-user',
      periodEnd: `2026-P${i}`,
      previousHwm: prevHwm,
      endingEquity: equity,
      cumulativeNetFlows: netFlows,
      commissionRate: 0.1,
      prevHash,
    });
    assert.ok(res.fee >= 0);
    assert.ok(res.newHwm >= prevHwm);
    if (res.adjustedEquity <= prevHwm) assert.equal(res.fee, 0);
    prevHwm = res.newHwm;
    prevHash = res.entryHash;
  }
});
