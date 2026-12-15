import test from 'node:test';
import assert from 'node:assert/strict';
import { rankWallets } from '../src/agent/wallet-recommendations.ts';

const wallet = (overrides = {}) => ({
  walletAddress: 'A',
  realizedReturn: 40,
  maxDrawdown: 10,
  winRate: 0.65,
  tradeCount: 40,
  holdingPeriodHours: 8,
  liquidityUsd: 50_000,
  volumeUsd: 500_000,
  concentration: 0.2,
  tokenRisk: 0.1,
  strategyLabels: ['Smart Money'],
  ...overrides,
});

test('Hermes recommendations require profitable history and return up to top 10 rankings', () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, idx) =>
      wallet({
        walletAddress: `SolTrader${idx + 1}`,
        realizedReturn: 30 + idx * 8,
      }),
    ),
    wallet({ walletAddress: 'LowHistory', tradeCount: 2 }),
    wallet({ walletAddress: 'Unprofitable', realizedReturn: -15 }),
  ];

  const result = rankWallets(rows, '2026-12-11T00:00:00.000Z');
  assert.equal(result.length, 10);
  assert.deepEqual(result.map((x) => x.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(result.some((x) => x.walletAddress === 'LowHistory'), false);
  assert.equal(result.some((x) => x.walletAddress === 'Unprofitable'), false);
  assert.equal(result[0].observedAt, '2026-12-11T00:00:00.000Z');
  assert.match(result[0].hermesThesis, /Smart Money/);
});
