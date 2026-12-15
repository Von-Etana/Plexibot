export interface TraderCandidate {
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
  strategyLabels: string[];
  sourceTransactionLinks: string[];
}

export interface RankedTrader extends TraderCandidate {
  rank: number;
  score: number;
  sampleSize: number;
  observedAt: string;
  hermesThesis: string;
}

function scoreCandidate(w: TraderCandidate): number {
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

function buildSummary(w: TraderCandidate, timeframe: string): string {
  const labels = w.strategyLabels.length ? w.strategyLabels.join(' · ') : 'Momentum';
  const winPct = Math.round(w.winRate * 100);
  return `${labels} (${timeframe}): +${w.realizedReturn.toFixed(1)}% realized return over ${w.tradeCount} trades (${winPct}% win rate, ${w.maxDrawdown.toFixed(1)}% max DD, ~${w.holdingPeriodHours.toFixed(1)}h hold).`;
}

export async function runGmgnHermesTraderResearch(params: {
  timeframe?: '1d' | '7d' | '30d';
  candidates?: TraderCandidate[];
} = {}): Promise<{
  available: boolean;
  reason?: string;
  recommendations: RankedTrader[];
  source: 'gmgn_mcp' | 'injected' | 'unavailable';
  timeframe: '1d' | '7d' | '30d';
  observedAt: string;
}> {
  const timeframe = params.timeframe ?? '7d';
  const observedAt = new Date().toISOString();

  let pool: TraderCandidate[] = [];
  let source: 'gmgn_mcp' | 'injected' | 'unavailable' = 'unavailable';

  if (params.candidates) {
    pool = params.candidates;
    source = 'injected';
  } else {
    const gmgnEndpoint = process.env.GMGN_MCP_ENDPOINT;
    const gmgnKey = process.env.GMGN_MCP_API_KEY;
    if (!gmgnEndpoint || !gmgnKey) {
      return {
        available: false,
        reason: 'Live GMGN research is not configured (set GMGN_MCP_ENDPOINT and GMGN_MCP_API_KEY).',
        recommendations: [],
        source: 'unavailable',
        timeframe,
        observedAt,
      };
    }

    try {
      const res = await fetch(`${gmgnEndpoint.replace(/\/$/, '')}/tools/call`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gmgnKey}`,
          'X-MCP-Version': '2024-11-05',
        },
        body: JSON.stringify({
          method: 'tools/call',
          params: { name: 'get_top_traders', arguments: { chain: 'sol', timeframe, limit: 25 } },
        }),
      });
      if (!res.ok) {
        return {
          available: false,
          reason: `GMGN MCP returned HTTP ${res.status}.`,
          recommendations: [],
          source: 'unavailable',
          timeframe,
          observedAt,
        };
      }
      const envelope = (await res.json()) as { result?: { content?: Array<{ text?: string }> } };
      const text = envelope.result?.content?.[0]?.text;
      if (text) {
        const parsed = JSON.parse(text) as { data?: TraderCandidate[] } | TraderCandidate[];
        const rows = Array.isArray(parsed) ? parsed : parsed.data;
        if (Array.isArray(rows) && rows.length > 0) {
          pool = rows;
          source = 'gmgn_mcp';
        }
      }
    } catch (err) {
      return {
        available: false,
        reason: err instanceof Error ? err.message : 'Unable to reach GMGN MCP.',
        recommendations: [],
        source: 'unavailable',
        timeframe,
        observedAt,
      };
    }
  }

  if (pool.length === 0) {
    return {
      available: false,
      reason: 'GMGN MCP returned no trader candidates for this timeframe.',
      recommendations: [],
      source: 'unavailable',
      timeframe,
      observedAt,
    };
  }

  const recommendations = pool
    .map((w) => ({
      ...w,
      strategyLabels: w.strategyLabels ?? ['Momentum'],
      sourceTransactionLinks: w.sourceTransactionLinks ?? [`https://gmgn.ai/sol/address/${w.walletAddress}`],
    }))
    .filter((w) => w.realizedReturn > 0 && w.tradeCount >= 20 && w.liquidityUsd >= 10_000 && w.volumeUsd > 0)
    .map((w) => ({
      ...w,
      score: scoreCandidate(w),
      sampleSize: w.tradeCount,
      observedAt,
      rank: 0,
      hermesThesis: buildSummary(w, timeframe),
    }))
    .sort((a, b) => b.score - a.score || b.tradeCount - a.tradeCount || a.walletAddress.localeCompare(b.walletAddress))
    .slice(0, 10)
    .map((w, i) => ({ ...w, rank: i + 1 }));

  return { available: true, recommendations, source, timeframe, observedAt };
}
