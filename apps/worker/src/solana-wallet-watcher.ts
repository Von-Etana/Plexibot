import { SOL_MINT } from '@plexi/exchange';
import type { ObservedWalletSwap } from './copy-trade-runner.js';

interface RpcSignatureInfo {
  signature: string;
  err: unknown;
  blockTime?: number | null;
}

interface RpcTokenBalance {
  mint: string;
  owner?: string;
  uiTokenAmount?: {
    uiAmount?: number | null;
  };
}

interface RpcParsedTx {
  blockTime?: number | null;
  meta?: {
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: RpcTokenBalance[];
    postTokenBalances?: RpcTokenBalance[];
  } | null;
}

/**
 * Polls confirmed transactions for a followed Solana wallet via JSON-RPC
 * and extracts net SPL token acquisitions (SOL -> SPL token buys).
 */
export class SolanaWalletWatcher {
  private readonly lastSeen = new Map<string, string>();

  constructor(
    private readonly rpcUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async fetchNewSwaps(walletAddress: string, limit = 5): Promise<ObservedWalletSwap[]> {
    const sigs = await this.rpc<RpcSignatureInfo[]>('getSignaturesForAddress', [
      walletAddress,
      { limit },
    ]);
    if (!Array.isArray(sigs) || sigs.length === 0) return [];

    const previous = this.lastSeen.get(walletAddress);
    const fresh: RpcSignatureInfo[] = [];
    for (const s of sigs) {
      if (s.signature === previous) break;
      if (!s.err) fresh.push(s);
    }
    this.lastSeen.set(walletAddress, sigs[0].signature);
    if (fresh.length === 0) return [];

    const swaps: ObservedWalletSwap[] = [];
    for (const info of fresh.reverse()) {
      const tx = await this.rpc<RpcParsedTx | null>('getTransaction', [
        info.signature,
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
      ]);
      const parsed = extractWalletBuySwap(walletAddress, info.signature, tx);
      if (parsed) swaps.push(parsed);
    }
    return swaps;
  }

  private async rpc<T>(method: string, params: unknown[]): Promise<T> {
    const res = await this.fetchFn(this.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (!res.ok) throw new Error(`Solana RPC ${method} HTTP ${res.status}`);
    const body = (await res.json()) as { result?: T; error?: { message?: string } };
    if (body.error) throw new Error(body.error.message ?? `Solana RPC ${method} error`);
    return body.result as T;
  }
}

export function extractWalletBuySwap(
  walletAddress: string,
  signature: string,
  tx: RpcParsedTx | null,
): ObservedWalletSwap | null {
  if (!tx?.meta || tx.meta.err) return null;
  const preMap = new Map<string, number>();
  for (const b of tx.meta.preTokenBalances ?? []) {
    if (b.owner === walletAddress) {
      preMap.set(b.mint, b.uiTokenAmount?.uiAmount ?? 0);
    }
  }
  for (const b of tx.meta.postTokenBalances ?? []) {
    if (b.owner !== walletAddress) continue;
    const before = preMap.get(b.mint) ?? 0;
    const after = b.uiTokenAmount?.uiAmount ?? 0;
    if (after > before && b.mint !== SOL_MINT) {
      const observedAt = tx.blockTime
        ? new Date(tx.blockTime * 1000).toISOString()
        : new Date().toISOString();
      return {
        sourceSignature: signature,
        inputMint: SOL_MINT,
        outputMint: b.mint,
        sourceAmountUsd: 0,
        observedAt,
      };
    }
  }
  return null;
}
