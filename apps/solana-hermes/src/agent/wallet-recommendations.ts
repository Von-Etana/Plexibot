export interface WalletPerformance {
  walletAddress: string;
  realizedReturn: number;
  maxDrawdown: number;
  winRate: number;
  tradeCount: number;
  holdingPeriodHours: number;
  liquidityUsd: number;
  volumeUsd: number;
  concentration: number;
  tokenRisk: number;
  strategyLabels?: string[];
  sourceTransactionLinks?: string[];
}

export interface WalletRecommendation extends WalletPerformance {
  rank: number;
  score: number;
  sampleSize: number;
  observedAt: string;
  hermesThesis: string;
}

export function buildHermesThesis(w: WalletPerformance): string {
  const labels = w.strategyLabels?.length ? w.strategyLabels.join(' · ') : 'Momentum';
  const winPct = Math.round(w.winRate * 100);
  return `${labels}: +${w.realizedReturn.toFixed(1)}% return across ${w.tradeCount} trades (${winPct}% win rate, ${w.maxDrawdown.toFixed(1)}% max DD, ~${w.holdingPeriodHours.toFixed(1)}h avg hold).`;
}

export function rankWallets(
  input: WalletPerformance[],
  observedAt = new Date().toISOString(),
  limit = 10,
): WalletRecommendation[] {
  const eligible = input.filter(
    (w) => w.realizedReturn > 0 && w.tradeCount >= 20 && w.liquidityUsd >= 10_000 && w.volumeUsd > 0,
  );
  return eligible
    .map((w) => ({
      ...w,
      score: scoreWallet(w),
      sampleSize: w.tradeCount,
      observedAt,
      rank: 0,
      hermesThesis: buildHermesThesis(w),
    }))
    .sort((a, b) => b.score - a.score || b.tradeCount - a.tradeCount || a.walletAddress.localeCompare(b.walletAddress))
    .slice(0, limit)
    .map((w, i) => ({ ...w, rank: i + 1 }));
}

export function scoreWallet(w: WalletPerformance): number {
  const returnScore = Math.max(-1, Math.min(1, w.realizedReturn / 100));
  const drawdownPenalty = Math.max(0, Math.min(1, w.maxDrawdown / 100));
  const winScore = Math.max(0, Math.min(1, w.winRate));
  const activity = Math.min(1, Math.log10(Math.max(1, w.tradeCount)) / 3);
  const liquidity = Math.min(1, Math.log10(Math.max(1, w.liquidityUsd)) / 7);
  const riskPenalty = Math.max(0, Math.min(1, (w.concentration + w.tokenRisk) / 2));
  return Number(
    (
      returnScore * 0.35 +
      winScore * 0.2 +
      activity * 0.15 +
      liquidity * 0.1 -
      drawdownPenalty * 0.1 -
      riskPenalty * 0.1
    ).toFixed(6),
  );
}
