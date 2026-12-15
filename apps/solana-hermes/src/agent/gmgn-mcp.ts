import { Connection, Keypair, VersionedTransaction } from '@solana/web3.js';
import type {
  PriceOutput,
  SwapOutput,
  TokenInfo,
  ToolResult,
} from '../types/index.js';
import { retry } from '../utils/retry.js';
import type { WalletPerformance } from './wallet-recommendations.js';

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SOL_MINT = 'So11111111111111111111111111111111111111112';

export interface SwapParams {
  wallet_private_key: string;
  input_mint: string;
  output_mint: string;
  amount_usd: number;
  slippage_bps: number;
}

/**
 * Client for GMGN MCP autotrading with automatic Jupiter v6 fallback on 5xx errors.
 */
export class GmgnMcpClient {
  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string,
    private readonly rpcUrl = 'https://api.devnet.solana.com',
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async callMcp<T>(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<{ status: number; result: ToolResult<T> }> {
    const res = await this.fetchFn(`${this.endpoint}/tools/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        'X-MCP-Version': '2024-11-05',
      },
      body: JSON.stringify({
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    });

    if (!res.ok) {
      return {
        status: res.status,
        result: { success: false, error: `GMGN MCP HTTP ${res.status}` },
      };
    }

    const envelope = (await res.json()) as {
      result?: { content?: Array<{ type?: string; text?: string }> };
    };
    const text = envelope.result?.content?.[0]?.text;
    if (!text) {
      return {
        status: res.status,
        result: { success: false, error: 'Empty GMGN MCP response' },
      };
    }
    const parsed = JSON.parse(text) as T;
    return { status: res.status, result: { success: true, data: parsed } };
  }

  async discoverProfitableWallets(params: { network?: string; limit?: number } = {}): Promise<ToolResult<WalletPerformance[]>> {
    try {
      const { result } = await retry(() => this.callMcp<WalletPerformance[]>('search_profitable_wallets', {
        network: params.network ?? 'solana', limit: params.limit ?? 50,
      }));
      return result;
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'wallet discovery failed' };
    }
  }

  /**
   * Fetches token safety & liquidity metadata via GMGN MCP.
   */
  async getTokenInfo(params: {
    token_mint?: string;
    token_symbol?: string;
  }): Promise<ToolResult<TokenInfo>> {
    try {
      const { result } = await retry(() =>
        this.callMcp<TokenInfo>('get_token_info', {
          ...(params.token_mint ? { token_address: params.token_mint } : {}),
          ...(params.token_symbol ? { symbol: params.token_symbol } : {}),
        }),
      );
      return result;
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'getTokenInfo failed',
      };
    }
  }

  /**
   * Queries GMGN MCP for top profitable Solana traders for Hermes research ranking.
   */
  async getTopTraders(params: {
    timeframe?: '1d' | '7d' | '30d';
    limit?: number;
  } = {}): Promise<ToolResult<WalletPerformance[]>> {
    try {
      const { result } = await retry(() =>
        this.callMcp<WalletPerformance[]>('get_top_traders', {
          chain: 'sol',
          timeframe: params.timeframe ?? '7d',
          limit: params.limit ?? 25,
        }),
      );
      return result;
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'getTopTraders failed',
      };
    }
  }

  /**
   * Fetches current USD price via GMGN MCP (with Jupiter Price API v2 fallback).
   */
  async getPrice(tokenMint: string): Promise<ToolResult<PriceOutput>> {
    try {
      const { result } = await this.callMcp<PriceOutput>('get_token_price', {
        token_address: tokenMint,
      });
      if (result.success) return result;
    } catch {
      // Fall through to Jupiter price fallback
    }

    try {
      const res = await this.fetchFn(
        `https://api.jup.ag/price/v2?ids=${encodeURIComponent(tokenMint)}`,
      );
      if (!res.ok) {
        return { success: false, error: `Price oracle failed (${res.status})` };
      }
      const json = (await res.json()) as {
        data?: Record<string, { price?: string }>;
      };
      const price = Number(json.data?.[tokenMint]?.price ?? 0);
      if (!Number.isFinite(price) || price <= 0) {
        return { success: false, error: 'Token price unavailable' };
      }
      return {
        success: true,
        data: {
          price_usd: price,
          change_24h_pct: 0,
          volume_24h: 0,
          source: 'jupiter_fallback',
          timestamp: new Date().toISOString(),
        },
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'getPrice failed',
      };
    }
  }

  /**
   * Executes a token swap via GMGN MCP, falling back to Jupiter v6 on 5xx responses.
   */
  async swap(params: SwapParams): Promise<ToolResult<SwapOutput>> {
    try {
      const { status, result } = await this.callMcp<SwapOutput>('swap', {
        wallet_private_key: params.wallet_private_key,
        input_mint: params.input_mint,
        output_mint: params.output_mint,
        amount: params.amount_usd,
        slippage_bps: params.slippage_bps,
      });
      if (result.success) return result;
      if (status >= 500 && status <= 504) {
        return this.jupiterSwapFallback(params);
      }
      return result;
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'swap failed',
      };
    }
  }

  private async jupiterSwapFallback(
    params: SwapParams,
  ): Promise<ToolResult<SwapOutput>> {
    try {
      const amountAtomic = Math.max(1, Math.floor(params.amount_usd * 1_000_000));
      const quoteUrl = new URL('https://quote-api.jup.ag/v6/quote');
      quoteUrl.searchParams.set('inputMint', params.input_mint);
      quoteUrl.searchParams.set('outputMint', params.output_mint);
      quoteUrl.searchParams.set('amount', String(amountAtomic));
      quoteUrl.searchParams.set('slippageBps', String(params.slippage_bps));

      const quoteRes = await this.fetchFn(quoteUrl.toString());
      if (!quoteRes.ok) {
        return { success: false, error: `Jupiter quote HTTP ${quoteRes.status}` };
      }
      const quoteResponse = (await quoteRes.json()) as {
        outAmount?: string;
        priceImpactPct?: string | number;
      };

      const kp = this.decodeKeypair(params.wallet_private_key);
      const swapRes = await this.fetchFn('https://quote-api.jup.ag/v6/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteResponse,
          userPublicKey: kp.publicKey.toBase58(),
          wrapAndUnwrapSol: true,
        }),
      });
      if (!swapRes.ok) {
        return { success: false, error: `Jupiter swap HTTP ${swapRes.status}` };
      }
      const { swapTransaction } = (await swapRes.json()) as {
        swapTransaction: string;
      };
      const txBuf = Buffer.from(swapTransaction, 'base64');
      const tx = VersionedTransaction.deserialize(txBuf);
      tx.sign([kp]);
      const conn = new Connection(this.rpcUrl, 'confirmed');
      const sig = await conn.sendRawTransaction(tx.serialize(), {
        skipPreflight: false,
      });
      return {
        success: true,
        data: {
          tx_signature: sig,
          input_amount: params.amount_usd,
          output_amount: Number(quoteResponse.outAmount ?? 0),
          price_impact_pct: Number(quoteResponse.priceImpactPct ?? 0),
        },
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Jupiter fallback failed',
      };
    }
  }

  private decodeKeypair(base58Key: string): Keypair {
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let num = 0n;
    for (const ch of base58Key) {
      const idx = alphabet.indexOf(ch);
      if (idx === -1) throw new Error('Invalid base58 private key');
      num = num * 58n + BigInt(idx);
    }
    const bytes: number[] = [];
    while (num > 0n) {
      bytes.unshift(Number(num & 0xffn));
      num >>= 8n;
    }
    for (const ch of base58Key) {
      if (ch === '1') bytes.unshift(0);
      else break;
    }
    return Keypair.fromSecretKey(Uint8Array.from(bytes));
  }
}
