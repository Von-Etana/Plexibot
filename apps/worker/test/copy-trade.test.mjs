import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCopyIdempotencyKey,
  evaluateAndExecuteCopySwap,
} from '../src/copy-trade-runner.ts';
import { extractWalletBuySwap } from '../src/solana-wallet-watcher.ts';
import { SOL_MINT } from '@plexi/exchange';

const TARGET_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const FOLLOWED_WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';

function makeBot(overrides = {}) {
  return {
    id: 'copy-bot-1',
    userId: 'user-1',
    accountId: 'acc-1',
    followedWallet: FOLLOWED_WALLET,
    status: 'active',
    sizingMode: 'fixed',
    sizingValue: 50,
    maxPerTrade: 50,
    maxDaily: 100,
    maxSlippageBps: 150,
    allowedMints: [],
    blockedMints: [],
    ...overrides,
  };
}

function makeSwap(overrides = {}) {
  return {
    sourceSignature: '5xSourceSig111111111111111111111111111111111111',
    inputMint: SOL_MINT,
    outputMint: TARGET_MINT,
    sourceAmountUsd: 100,
    observedAt: '2026-12-15T12:00:00.000Z',
    ...overrides,
  };
}

function makeDeps(overrides = {}) {
  const recordedTxs = [];
  const recordedNotes = [];
  const processed = new Set();
  let swapCalls = 0;

  const deps = {
    isKilled: async () => false,
    hasProcessed: async (_u, key) => processed.has(key),
    getDailySpentUsd: async () => 0,
    getWalletBalanceLamports: async () => 5_000_000_000n, // 5 SOL ($1,000 at $200/SOL)
    getSolPriceUsd: async () => 200,
    checkTokenSafety: async (mint) => ({
      mint,
      symbol: 'BONK',
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: true,
      liquidityUsd: 120_000,
      top10HolderPercent: 18,
    }),
    executeSwap: async (input) => {
      swapCalls++;
      return {
        signature: `5xMirroredSig${swapCalls}`,
        status: 'confirmed',
        plexiFeeAtomic: input.amountAtomic / 100n,
      };
    },
    recordTransaction: async (tx) => {
      processed.add(tx.idempotencyKey);
      recordedTxs.push(tx);
    },
    recordJournalNote: async (note) => {
      recordedNotes.push(note);
    },
    ...overrides,
  };

  return { deps, recordedTxs, recordedNotes, getSwapCalls: () => swapCalls };
}

test('copy-trade runner skips paused bots, kill switches, and duplicate source signatures', async () => {
  const { deps, getSwapCalls } = makeDeps();

  const pausedRes = await evaluateAndExecuteCopySwap(makeBot({ status: 'paused' }), makeSwap(), deps);
  assert.equal(pausedRes.executed, false);
  assert.equal(pausedRes.reason, 'COPY_BOT_PAUSED');

  const killedRes = await evaluateAndExecuteCopySwap(
    makeBot(),
    makeSwap(),
    { ...deps, isKilled: async () => true },
  );
  assert.equal(killedRes.executed, false);
  assert.equal(killedRes.reason, 'KILL_SWITCH_ACTIVE');

  // Execute once, then replay the exact same source signature
  const first = await evaluateAndExecuteCopySwap(makeBot(), makeSwap(), deps);
  assert.equal(first.executed, true);
  assert.equal(first.idempotencyKey, buildCopyIdempotencyKey('copy-bot-1', makeSwap().sourceSignature));

  const dup = await evaluateAndExecuteCopySwap(makeBot(), makeSwap(), deps);
  assert.equal(dup.executed, false);
  assert.equal(dup.reason, 'DUPLICATE_SOURCE_SIGNATURE');
  assert.equal(getSwapCalls(), 1);
});

test('copy-trade runner enforces daily cap, maxPerTrade, mint filters, and fail-closed token safety', async () => {
  const { deps } = makeDeps({ getDailySpentUsd: async () => 100 });
  const capRes = await evaluateAndExecuteCopySwap(makeBot({ maxDaily: 100 }), makeSwap(), deps);
  assert.equal(capRes.executed, false);
  assert.equal(capRes.reason, 'DAILY_CAP_EXCEEDED');

  const blockedRes = await evaluateAndExecuteCopySwap(
    makeBot({ blockedMints: [TARGET_MINT] }),
    makeSwap(),
    makeDeps().deps,
  );
  assert.equal(blockedRes.executed, false);
  assert.equal(blockedRes.reason, 'OUTPUT_MINT_BLOCKED');

  const notAllowedRes = await evaluateAndExecuteCopySwap(
    makeBot({ allowedMints: ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'] }),
    makeSwap(),
    makeDeps().deps,
  );
  assert.equal(notAllowedRes.executed, false);
  assert.equal(notAllowedRes.reason, 'OUTPUT_MINT_NOT_ALLOWED');

  const noSafetyRes = await evaluateAndExecuteCopySwap(
    makeBot(),
    makeSwap(),
    makeDeps({ checkTokenSafety: async () => null }).deps,
  );
  assert.equal(noSafetyRes.executed, false);
  assert.equal(noSafetyRes.reason, 'TOKEN_SAFETY_UNAVAILABLE');

  const unsafeRes = await evaluateAndExecuteCopySwap(
    makeBot(),
    makeSwap(),
    makeDeps({
      checkTokenSafety: async (mint) => ({
        mint,
        symbol: 'RUG',
        mintAuthorityRevoked: false,
        freezeAuthorityRevoked: true,
        liquidityUsd: 100_000,
        top10HolderPercent: 10,
      }),
    }).deps,
  );
  assert.equal(unsafeRes.executed, false);
  assert.match(unsafeRes.reason, /mint authority is active/);
});

test('copy-trade runner respects SOL reserve, executes happy-path swap, and logs transaction + journal note', async () => {
  // Insufficient reserve check: 0.25 SOL order ($50 at $200/SOL) + 0.01 SOL reserve > 0.25 SOL balance
  const lowBal = await evaluateAndExecuteCopySwap(
    makeBot(),
    makeSwap(),
    makeDeps({ getWalletBalanceLamports: async () => 250_000_000n }).deps,
  );
  assert.equal(lowBal.executed, false);
  assert.equal(lowBal.reason, 'INSUFFICIENT_SOL_BALANCE_OR_RESERVE');

  // Happy path: percentage mode 20% of $1,000 ($200) capped by maxPerTrade ($40) -> 0.2 SOL = 200_000_000 lamports
  const harness = makeDeps();
  const res = await evaluateAndExecuteCopySwap(
    makeBot({ sizingMode: 'percentage', sizingValue: 20, maxPerTrade: 40 }),
    makeSwap(),
    harness.deps,
  );
  assert.equal(res.executed, true);
  assert.equal(res.amountAtomic, '200000000');
  assert.equal(harness.recordedTxs.length, 1);
  assert.equal(harness.recordedNotes.length, 1);
});

test('SolanaWalletWatcher extracts SPL buy swaps from parsed RPC transactions', () => {
  const swap = extractWalletBuySwap(FOLLOWED_WALLET, 'sig-123', {
    blockTime: 1765800000,
    meta: {
      err: null,
      preTokenBalances: [{ mint: TARGET_MINT, owner: FOLLOWED_WALLET, uiTokenAmount: { uiAmount: 10 } }],
      postTokenBalances: [{ mint: TARGET_MINT, owner: FOLLOWED_WALLET, uiTokenAmount: { uiAmount: 250 } }],
    },
  });
  assert.ok(swap);
  assert.equal(swap.sourceSignature, 'sig-123');
  assert.equal(swap.outputMint, TARGET_MINT);
});
