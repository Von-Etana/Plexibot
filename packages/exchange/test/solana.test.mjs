import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeSolanaToken,
  SOL_MINT,
  SolanaDexExchange,
  USDC_MINT,
} from '../src/index.ts';

const SAFE_TOKEN = {
  mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  symbol: 'BONK',
  mintAuthorityRevoked: true,
  freezeAuthorityRevoked: true,
  liquidityUsd: 450_000,
  top10HolderPercent: 18.5,
};

test('assertSafeSolanaToken rejects mintable, freezable, illiquid, or concentrated meme coins', () => {
  assert.ok(assertSafeSolanaToken(SAFE_TOKEN));

  assert.throws(
    () => assertSafeSolanaToken({ ...SAFE_TOKEN, mintAuthorityRevoked: false }),
    /mint authority/,
  );
  assert.throws(
    () => assertSafeSolanaToken({ ...SAFE_TOKEN, freezeAuthorityRevoked: false }),
    /freeze authority/,
  );
  assert.throws(
    () => assertSafeSolanaToken({ ...SAFE_TOKEN, liquidityUsd: 5000 }),
    /liquidity/,
  );
  assert.throws(
    () => assertSafeSolanaToken({ ...SAFE_TOKEN, top10HolderPercent: 62 }),
    /concentration/,
  );
});

test('SolanaDexExchange fetches Jupiter quote, blocks high impact, and enforces RiskDecision', async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        inputMint: SOL_MINT,
        outputMint: SAFE_TOKEN.mint,
        inAmount: '1000000000',
        outAmount: '250000000',
        priceImpactPct: '0.005',
        routePlan: [{ swapInfo: { label: 'Raydium' } }],
      };
    },
  });

  const dex = new SolanaDexExchange(
    {
      venue: 'solana_jupiter',
      cluster: 'devnet',
      publicKey: USDC_MINT,
      maxSlippageBps: 150,
      maxPriceImpactBps: 200,
    },
    mockFetch,
  );

  const quote = await dex.fetchQuote({
    inputMint: SOL_MINT,
    outputMint: SAFE_TOKEN.mint,
    amountRaw: '1000000000',
  });
  assert.equal(quote.routeLabel, 'Raydium');

  const intent = {
    idempotencyKey: 'sol-k1',
    botId: 'b1',
    strategyId: 'meme_momentum',
    symbol: 'BONK/SOL',
    positionId: 'p1',
    side: 'buy',
    quantity: 1000,
    reduceOnly: false,
  };

  // Rejected by risk engine -> throws
  assert.throws(
    () =>
      dex.executeSwap(
        intent,
        quote,
        SAFE_TOKEN,
        { approved: false, reason: 'MAX_EXPOSURE' },
        0.00003,
      ),
    /MAX_EXPOSURE/,
  );

  // Approved -> returns idempotent Fill
  const fill1 = dex.executeSwap(
    intent,
    quote,
    SAFE_TOKEN,
    { approved: true, reason: 'OK' },
    0.00003,
  );
  const fill2 = dex.executeSwap(
    intent,
    quote,
    SAFE_TOKEN,
    { approved: true, reason: 'OK' },
    0.00003,
  );
  assert.deepEqual(fill1, fill2);
  assert.equal(fill1.orderKey, 'sol-k1');

  // High price impact quote is rejected
  const highImpactFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { priceImpactPct: '0.08' }; // 800 bps > 200 bps
    },
  });
  const strictDex = new SolanaDexExchange(
    {
      venue: 'solana_jupiter',
      cluster: 'devnet',
      publicKey: USDC_MINT,
      maxSlippageBps: 150,
      maxPriceImpactBps: 200,
    },
    highImpactFetch,
  );
  await assert.rejects(
    () =>
      strictDex.fetchQuote({
        inputMint: SOL_MINT,
        outputMint: SAFE_TOKEN.mint,
        amountRaw: '1000000000',
      }),
    /Price impact/,
  );
});
