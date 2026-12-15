import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApi } from '../src/index.ts';
import { MemoryApiStore } from '../src/memory-store.ts';
import { runGmgnHermesTraderResearch } from '../src/solana/gmgn-hermes-research.ts';
import { EnvKeyProvider } from '@plexi/core';

test('managed Solana wallet creation and copy trade configuration never expose secrets', async (t) => {
  const store = new MemoryApiStore();
  const key = randomBytes(32).toString('base64');
  const app = await createApi(async () => {}, 'silent', { store,
    auth: { sendEmail: async () => {} },
    trading: { keyProvider: new EnvKeyProvider('k1', { k1: key }) },
  });
  t.after(() => app.close());
  const reg = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'sol@example.com', password: 'Password123!' } });
  const token = reg.json().sessionToken;
  const wallet = await app.inject({ method: 'POST', url: '/solana/wallets', headers: { authorization: `Bearer ${token}` } });
  assert.equal(wallet.statusCode, 201);
  assert.match(wallet.json().wallet.publicKey, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  assert.equal(JSON.stringify(wallet.json()).includes('secretKey'), false);
  const copy = await app.inject({ method: 'POST', url: '/solana/copy-trades', headers: { authorization: `Bearer ${token}` }, payload: { accountId: wallet.json().wallet.id, followedWallet: wallet.json().wallet.publicKey, sizingMode: 'percentage', sizingValue: 10, maxPerTrade: 100, maxDaily: 500 } });
  assert.equal(copy.statusCode, 201);
  const paused = await app.inject({ method: 'POST', url: `/solana/copy-trades/${copy.json().copyTrade.id}/pause`, headers: { authorization: `Bearer ${token}` } });
  assert.equal(paused.json().copyTrade.status, 'paused');

  const refreshed = await app.inject({
    method: 'POST',
    url: '/solana/recommendations/refresh',
    headers: { authorization: `Bearer ${token}` },
    payload: { timeframe: '7d' },
  });
  assert.equal(refreshed.statusCode, 503);
  assert.equal(refreshed.json().available, false);
  assert.deepEqual(refreshed.json().recommendations, []);

  const seeded = await runGmgnHermesTraderResearch({
    timeframe: '7d',
    candidates: Array.from({ length: 12 }, (_, idx) => ({
      walletAddress: `Trader${idx + 1}`,
      realizedReturn: 25 + idx * 5,
      maxDrawdown: 10,
      winRate: 0.65,
      tradeCount: 30,
      holdingPeriodHours: 6,
      liquidityUsd: 50_000,
      volumeUsd: 250_000,
      concentration: 0.2,
      tokenRisk: 0.1,
      strategyLabels: ['Momentum'],
      sourceTransactionLinks: [],
    })),
  });
  assert.equal(seeded.available, true);
  assert.equal(seeded.recommendations.length, 10);
  assert.equal(seeded.recommendations[0].rank, 1);
});
