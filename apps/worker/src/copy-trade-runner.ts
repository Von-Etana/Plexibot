import {
  assertSafeSolanaToken,
  calculatePlexiFee,
  SOL_MINT,
  USDC_MINT,
  type SolanaTokenSafety,
} from '@plexi/exchange';

export interface CopyTradeConfig {
  id: string;
  userId: string;
  accountId: string;
  followedWallet: string;
  status: 'active' | 'paused';
  sizingMode: 'fixed' | 'percentage';
  sizingValue: number;
  maxPerTrade: number;
  maxDaily: number;
  maxSlippageBps: number;
  allowedMints: string[];
  blockedMints: string[];
}

export interface ObservedWalletSwap {
  sourceSignature: string;
  inputMint: string;
  outputMint: string;
  sourceAmountUsd: number;
  observedAt: string;
}

export interface CopyTradeResult {
  executed: boolean;
  reason: string;
  idempotencyKey: string;
  signature?: string;
  amountAtomic?: string;
  plexiFeeAtomic?: string;
}

export interface CopyTradeExecutionDeps {
  minReserveLamports?: bigint;
  isKilled: (userId: string) => Promise<boolean>;
  hasProcessed: (userId: string, idempotencyKey: string) => Promise<boolean>;
  getDailySpentUsd: (userId: string, accountId: string) => Promise<number>;
  getWalletBalanceLamports: (accountId: string) => Promise<bigint>;
  getSolPriceUsd: () => Promise<number>;
  checkTokenSafety: (mint: string) => Promise<SolanaTokenSafety | null>;
  executeSwap: (input: {
    accountId: string;
    inputMint: string;
    outputMint: string;
    amountAtomic: bigint;
    slippageBps: number;
  }) => Promise<{ signature: string; status: 'confirmed' | 'pending' | 'failed'; plexiFeeAtomic: bigint }>;
  recordTransaction: (input: {
    userId: string;
    accountId: string;
    kind: 'swap';
    status: 'pending' | 'confirmed' | 'failed';
    assetMint: string;
    amountAtomic: string;
    plexiFeeAtomic: string;
    idempotencyKey: string;
    signature: string | null;
    sourceSignature: string;
  }) => Promise<void>;
  recordJournalNote?: (input: {
    userId: string;
    positionId: string;
    note: string;
    tags: string[];
  }) => Promise<void>;
}

const DEFAULT_MIN_RESERVE_LAMPORTS = 10_000_000n; // 0.01 SOL
const LAMPORTS_PER_SOL = 1_000_000_000;

export function buildCopyIdempotencyKey(botId: string, sourceSignature: string): string {
  return `copy:${botId}:${sourceSignature}`;
}

export async function evaluateAndExecuteCopySwap(
  bot: CopyTradeConfig,
  swap: ObservedWalletSwap,
  deps: CopyTradeExecutionDeps,
): Promise<CopyTradeResult> {
  const idempotencyKey = buildCopyIdempotencyKey(bot.id, swap.sourceSignature);

  // 1. Bot status check
  if (bot.status !== 'active') {
    return { executed: false, reason: 'COPY_BOT_PAUSED', idempotencyKey };
  }

  // 2. Kill switch priority
  if (await deps.isKilled(bot.userId)) {
    return { executed: false, reason: 'KILL_SWITCH_ACTIVE', idempotencyKey };
  }

  // 3. Restart-safe idempotency check
  if (await deps.hasProcessed(bot.userId, idempotencyKey)) {
    return { executed: false, reason: 'DUPLICATE_SOURCE_SIGNATURE', idempotencyKey };
  }

  // 4. Allowed / blocked token mint filters
  if (bot.blockedMints.includes(swap.outputMint)) {
    return { executed: false, reason: 'OUTPUT_MINT_BLOCKED', idempotencyKey };
  }
  if (bot.allowedMints.length > 0 && !bot.allowedMints.includes(swap.outputMint)) {
    return { executed: false, reason: 'OUTPUT_MINT_NOT_ALLOWED', idempotencyKey };
  }

  // 5. Fail-closed Solana token safety gate for non-SOL/USDC targets
  if (swap.outputMint !== SOL_MINT && swap.outputMint !== USDC_MINT) {
    const safety = await deps.checkTokenSafety(swap.outputMint);
    if (!safety) {
      return { executed: false, reason: 'TOKEN_SAFETY_UNAVAILABLE', idempotencyKey };
    }
    try {
      assertSafeSolanaToken(safety);
    } catch (err) {
      return {
        executed: false,
        reason: err instanceof Error ? err.message : 'TOKEN_SAFETY_REJECTED',
        idempotencyKey,
      };
    }
  }

  // 6. Balance, SOL price, and sizing calculation
  const [balanceLamports, solPriceUsd, dailySpentUsd] = await Promise.all([
    deps.getWalletBalanceLamports(bot.accountId),
    deps.getSolPriceUsd(),
    deps.getDailySpentUsd(bot.userId, bot.accountId),
  ]);

  if (!Number.isFinite(solPriceUsd) || solPriceUsd <= 0) {
    return { executed: false, reason: 'SOL_PRICE_UNAVAILABLE', idempotencyKey };
  }

  const walletUsd = (Number(balanceLamports) / LAMPORTS_PER_SOL) * solPriceUsd;
  const rawOrderUsd =
    bot.sizingMode === 'fixed'
      ? bot.sizingValue
      : (walletUsd * bot.sizingValue) / 100;
  const cappedPerTradeUsd = Math.min(rawOrderUsd, bot.maxPerTrade);
  const remainingDailyUsd = bot.maxDaily - dailySpentUsd;

  if (remainingDailyUsd <= 0) {
    return { executed: false, reason: 'DAILY_CAP_EXCEEDED', idempotencyKey };
  }

  const finalOrderUsd = Math.min(cappedPerTradeUsd, remainingDailyUsd);
  if (finalOrderUsd <= 0) {
    return { executed: false, reason: 'ORDER_SIZE_ZERO', idempotencyKey };
  }

  // 7. Convert USD order size to lamports and enforce SOL reserve
  const amountLamports = BigInt(Math.floor((finalOrderUsd / solPriceUsd) * LAMPORTS_PER_SOL));
  const minReserve = deps.minReserveLamports ?? DEFAULT_MIN_RESERVE_LAMPORTS;
  if (amountLamports <= 0n || balanceLamports < amountLamports + minReserve) {
    return { executed: false, reason: 'INSUFFICIENT_SOL_BALANCE_OR_RESERVE', idempotencyKey };
  }

  const feePreview = calculatePlexiFee(amountLamports);

  // 8. Execute swap and persist transaction + journal note
  try {
    const exec = await deps.executeSwap({
      accountId: bot.accountId,
      inputMint: SOL_MINT,
      outputMint: swap.outputMint,
      amountAtomic: amountLamports,
      slippageBps: bot.maxSlippageBps,
    });

    await deps.recordTransaction({
      userId: bot.userId,
      accountId: bot.accountId,
      kind: 'swap',
      status: exec.status,
      assetMint: SOL_MINT,
      amountAtomic: amountLamports.toString(),
      plexiFeeAtomic: exec.plexiFeeAtomic.toString(),
      idempotencyKey,
      signature: exec.signature,
      sourceSignature: swap.sourceSignature,
    });

    if (deps.recordJournalNote) {
      await deps.recordJournalNote({
        userId: bot.userId,
        positionId: idempotencyKey,
        note: `Mirrored ${bot.followedWallet.slice(0, 6)}… swap into ${swap.outputMint.slice(0, 6)}… ($${finalOrderUsd.toFixed(2)} / ${amountLamports.toString()} lamports, tx ${exec.signature.slice(0, 10)}…).`,
        tags: ['copy-trade', 'solana'],
      });
    }

    return {
      executed: true,
      reason: 'EXECUTED',
      idempotencyKey,
      signature: exec.signature,
      amountAtomic: amountLamports.toString(),
      plexiFeeAtomic: feePreview.plexiFeeAtomic.toString(),
    };
  } catch (err) {
    await deps.recordTransaction({
      userId: bot.userId,
      accountId: bot.accountId,
      kind: 'swap',
      status: 'failed',
      assetMint: SOL_MINT,
      amountAtomic: amountLamports.toString(),
      plexiFeeAtomic: '0',
      idempotencyKey,
      signature: null,
      sourceSignature: swap.sourceSignature,
    });

    return {
      executed: false,
      reason: err instanceof Error ? err.message : 'SWAP_EXECUTION_FAILED',
      idempotencyKey,
    };
  }
}
