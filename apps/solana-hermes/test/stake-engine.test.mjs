import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildConfig } from '../src/config/index.ts';
import { MartingaleManager } from '../src/engine/martingale.ts';
import { StakeEngine } from '../src/engine/stake-engine.ts';
import { SniperStakeEngine } from '../src/engine/sniper-stake-engine.ts';

function makeMemoryRedis() {
  const kv = new Map();
  const sets = new Map();
  return {
    async get(k) { return kv.get(k) ?? null; },
    async set(k, v) { kv.set(k, v); return 'OK'; },
    async del(k) { return kv.delete(k) ? 1 : 0; },
    async smembers(k) { return Array.from(sets.get(k) ?? []); },
    async sadd(k, ...m) {
      const s = sets.get(k) ?? new Set();
      m.forEach((x) => s.add(x));
      sets.set(k, s);
      return m.length;
    },
    async srem(k, ...m) {
      const s = sets.get(k) ?? new Set();
      let c = 0;
      m.forEach((x) => { if (s.delete(x)) c++; });
      return c;
    },
    async scard(k) { return (sets.get(k) ?? new Set()).size; },
    async quit() { return 'OK'; },
  };
}

test('Martingale StakeEngine doubles on loss up to 40% cap, resets on win, and halts below 1.0 SOL', async () => {
  const redis = makeMemoryRedis();
  const cfg = buildConfig('MGALE', {});
  const mgr = new MartingaleManager(redis, 'mgale:');
  const engine = new StakeEngine(mgr, cfg);
  engine.initDaySnapshot(1000);

  // Below 1.0 SOL -> halted
  const lowSol = await engine.calculate(1000, 0.85);
  assert.equal(lowSol.halted, true);
  assert.match(lowSol.halt_reason, /below minimum 1 SOL/);

  // Streak 0 -> 10% ($100)
  const s0 = await engine.calculate(1000, 2.5);
  assert.equal(s0.halted, false);
  assert.equal(s0.stake_usd, 100);
  assert.equal(s0.multiplier, 1);

  // Loss 1 -> 20% ($200)
  await mgr.recordLoss(100);
  const s1 = await engine.calculate(1000, 2.5);
  assert.equal(s1.stake_usd, 200);
  assert.equal(s1.multiplier, 2);

  // Loss 2 -> 40% ($400)
  await mgr.recordLoss(200);
  const s2 = await engine.calculate(1000, 2.5);
  assert.equal(s2.stake_usd, 400);
  assert.equal(s2.multiplier, 4);

  // Loss 3 -> 8x raw ($800) capped at 40% ($400)
  await mgr.recordLoss(400);
  const s3 = await engine.calculate(1000, 2.5);
  assert.equal(s3.stake_usd, 400);
  assert.equal(s3.capped_by_hard_limit, true);

  // Win -> resets to 10% ($100)
  await mgr.recordWin(400);
  const sWin = await engine.calculate(1000, 2.5);
  assert.equal(sWin.stake_usd, 100);
  assert.equal(sWin.multiplier, 1);

  // Daily loss limit (-50%)
  const haltedDaily = await engine.calculate(490, 2.5);
  assert.equal(haltedDaily.halted, true);
  assert.match(haltedDaily.halt_reason, /Daily loss limit/);

  // TP +35% / SL -30%
  assert.equal(engine.checkExitCondition(100, 136, 100).reason, 'TAKE_PROFIT');
  assert.equal(engine.checkExitCondition(100, 69, 100).reason, 'STOP_LOSS');
});

test('SniperStakeEngine stays flat 10%, halts below 1.0 SOL, and exits at +30% / -30%', () => {
  const cfg = buildConfig('SNIPER', {});
  const sniper = new SniperStakeEngine(cfg);
  sniper.initDaySnapshot(1000);

  assert.equal(sniper.calculate(1000, 0.99).halted, true);
  const ok = sniper.calculate(1000, 1.5);
  assert.equal(ok.halted, false);
  assert.equal(ok.stake_usd, 100);
  assert.equal(ok.multiplier, 1);

  assert.equal(sniper.calculate(590, 1.5).halted, true);
  assert.equal(sniper.checkExitCondition(100, 130, 100).reason, 'TAKE_PROFIT');
  assert.equal(sniper.checkExitCondition(100, 70, 100).reason, 'STOP_LOSS');
});
