import { z } from 'zod';
import type { Fill, OrderIntent } from '@plexi/core/trading';
import type { RiskDecision } from '@plexi/risk';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const solanaTokenSafetySchema = z.object({
  mint: z.string().regex(base58Regex, 'Invalid Solana mint address'),
  symbol: z.string().min(1).max(20),
  mintAuthorityRevoked: z.boolean(),
  freezeAuthorityRevoked: z.boolean(),
  liquidityUsd: z.number().nonnegative(),
  top10HolderPercent: z.number().min(0).max(100),
});

export type SolanaTokenSafety = z.infer<typeof solanaTokenSafetySchema>;

export interface SolanaSafetyThresholds {
  minLiquidityUsd: number;
  maxTop10HolderPercent: number;
}

export const DEFAULT_SOLANA_SAFETY: SolanaSafetyThresholds = {
  minLiquidityUsd: 25_000,
  maxTop10HolderPercent: 35,
};

export function assertSafeSolanaToken(
  token: unknown,
  thresholds: SolanaSafetyThresholds = DEFAULT_SOLANA_SAFETY,
): SolanaTokenSafety {
  const parsed = solanaTokenSafetySchema.parse(token);
  if (!parsed.mintAuthorityRevoked) {
    throw new Error(`Unsafe token ${parsed.symbol}: mint authority is active`);
  }
  if (!parsed.freezeAuthorityRevoked) {
    throw new Error(`Unsafe token ${parsed.symbol}: freeze authority is active`);
  }
  if (parsed.liquidityUsd < thresholds.minLiquidityUsd) {
    throw new Error(
      `Unsafe token ${parsed.symbol}: liquidity $${parsed.liquidityUsd} below $${thresholds.minLiquidityUsd}`,
    );
  }
  if (parsed.top10HolderPercent > thresholds.maxTop10HolderPercent) {
    throw new Error(
      `Unsafe token ${parsed.symbol}: top-10 concentration ${parsed.top10HolderPercent}% exceeds ${thresholds.maxTop10HolderPercent}%`,
    );
  }
  return parsed;
}

export const solanaAccountSchema = z.object({
  venue: z.literal('solana_jupiter'),
  cluster: z.enum(['devnet', 'mainnet-beta']).default('devnet'),
  publicKey: z.string().regex(base58Regex, 'Invalid Solana wallet public key'),
  maxSlippageBps: z.number().int().min(1).max(1500).default(150),
  maxPriceImpactBps: z.number().int().min(1).max(1500).default(300),
});

export type SolanaAccountConfig = z.infer<typeof solanaAccountSchema>;

export interface JupiterQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: number;
  slippageBps: number;
  routeLabel: string;
}

export class SolanaDexExchange {
  private readonly orders = new Map<string, Fill>();

  constructor(
    readonly config: SolanaAccountConfig,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly jupiterQuoteUrl = 'https://quote-api.jup.ag/v6/quote',
  ) {
    solanaAccountSchema.parse(config);
  }

  async fetchQuote(input: {
    inputMint: string;
    outputMint: string;
    amountRaw: string;
    slippageBps?: number;
  }): Promise<JupiterQuote> {
    const slippage = input.slippageBps ?? this.config.maxSlippageBps;
    if (slippage > this.config.maxSlippageBps) {
      throw new Error('Requested slippage exceeds account maxSlippageBps');
    }
    const url = new URL(this.jupiterQuoteUrl);
    url.searchParams.set('inputMint', input.inputMint);
    url.searchParams.set('outputMint', input.outputMint);
    url.searchParams.set('amount', input.amountRaw);
    url.searchParams.set('slippageBps', String(slippage));

    const res = await this.fetchFn(url.toString());
    if (!res.ok) {
      throw new Error(`Jupiter quote failed (${res.status})`);
    }
    const raw = (await res.json()) as {
      inputMint?: string;
      outputMint?: string;
      inAmount?: string;
      outAmount?: string;
      priceImpactPct?: string | number;
      routePlan?: Array<{ swapInfo?: { label?: string } }>;
    };
    const impactPct = Number(raw.priceImpactPct ?? 0);
    if (!Number.isFinite(impactPct) || impactPct * 10_000 > this.config.maxPriceImpactBps) {
      throw new Error(
        `Price impact ${(impactPct * 100).toFixed(2)}% exceeds maxPriceImpactBps`,
      );
    }
    return {
      inputMint: raw.inputMint ?? input.inputMint,
      outputMint: raw.outputMint ?? input.outputMint,
      inAmount: raw.inAmount ?? input.amountRaw,
      outAmount: raw.outAmount ?? '0',
      priceImpactPct: impactPct,
      slippageBps: slippage,
      routeLabel: raw.routePlan?.[0]?.swapInfo?.label ?? 'Jupiter',
    };
  }

  executeSwap(
    intent: OrderIntent,
    quote: JupiterQuote,
    tokenSafety: SolanaTokenSafety,
    decision: RiskDecision,
    executionPrice: number,
  ): Fill {
    if (!decision.approved) {
      throw new Error(`Risk rejected Solana swap: ${decision.reason}`);
    }
    assertSafeSolanaToken(tokenSafety);
    if (quote.priceImpactPct * 10_000 > this.config.maxPriceImpactBps) {
      throw new Error('Quote price impact exceeds limit');
    }
    const existing = this.orders.get(intent.idempotencyKey);
    if (existing) return existing;

    const fee = intent.quantity * executionPrice * 0.0025; // 25 bps DEX + priority fee estimate
    const fill: Fill = {
      id: `sol:${intent.idempotencyKey}`,
      orderKey: intent.idempotencyKey,
      quantity: intent.quantity,
      price: executionPrice,
      fee,
    };
    this.orders.set(intent.idempotencyKey, fill);
    return fill;
  }
}
