'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { CopyButton } from '../../components/ui/CopyButton';
import { SparkleIcon } from '../../components/ui/Icons';
import { InfoTip } from '../../components/ui/InfoTip';

type Recommendation = {
  walletAddress: string;
  rank: number;
  score: number;
  realizedReturn: number;
  maxDrawdown: number;
  winRate: number;
  sampleSize: number;
  holdingPeriodHours?: number;
  liquidityUsd?: number;
  volumeUsd?: number;
  strategyLabels?: string[];
  sourceTransactionLinks?: string[];
  hermesThesis?: string;
};

type ResearchResponse = {
  recommendations: Recommendation[];
  observedAt: string;
  source?: string;
  hermesModel?: string;
  timeframe?: '1d' | '7d' | '30d';
};

function compactUsd(val?: number): string {
  if (!val || !Number.isFinite(val)) return '—';
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
  return `$${val.toFixed(0)}`;
}

export default function RecommendationsPage() {
  const [rows, setRows] = useState<Recommendation[]>([]);
  const [observedAt, setObservedAt] = useState('');
  const [source, setSource] = useState('unavailable');
  const [timeframe, setTimeframe] = useState<'1d' | '7d' | '30d'>('7d');
  const [sortBy, setSortBy] = useState<'rank' | 'return' | 'winRate' | 'volume'>('rank');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [researching, setResearching] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch<ResearchResponse>('/solana/recommendations');
      setRows(result.recommendations);
      setObservedAt(result.observedAt);
      if (result.source) setSource(result.source);
      if (result.timeframe) setTimeframe(result.timeframe);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : 'No research snapshot yet.');
    } finally {
      setLoading(false);
    }
  }, []);

  async function runHermesResearch(tf: '1d' | '7d' | '30d' = timeframe) {
    setResearching(true);
    setError('');
    setNotice('');
    try {
      const result = await apiFetch<ResearchResponse>('/solana/recommendations/refresh', {
        method: 'POST',
        body: JSON.stringify({ timeframe: tf }),
      });
      setRows(result.recommendations);
      setObservedAt(result.observedAt);
      setSource(result.source ?? 'hermes_research_snapshot');
      setTimeframe(tf);
      setNotice(`Plexi + GMGN research updated (${result.recommendations.length} profitable Solana traders ranked).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run Plexi + GMGN research.');
    } finally {
      setResearching(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);

  const sortedRows = [...rows].sort((a, b) => {
    if (sortBy === 'return') return b.realizedReturn - a.realizedReturn;
    if (sortBy === 'winRate') return b.winRate - a.winRate;
    if (sortBy === 'volume') return (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0);
    return a.rank - b.rank;
  });

  const age = observedAt ? Date.now() - new Date(observedAt).getTime() : 0;
  const avgWinRate = rows.length ? (rows.reduce((s, r) => s + r.winRate, 0) / rows.length) * 100 : 0;
  const avgDrawdown = rows.length ? rows.reduce((s, r) => s + r.maxDrawdown, 0) / rows.length : 0;
  const totalVol = rows.reduce((s, r) => s + (r.volumeUsd ?? 0), 0);

  return (
    <section className="page-shell" aria-labelledby="rec-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">GMGN Smart Money · Rules-Based Ranking</p>
          <h1 id="rec-heading">Top 10 Profitable Solana Traders</h1>
          <p className="muted">
            Filtered by realized profit, liquidity depth, and drawdown control. Historical performance does not guarantee future returns.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="badge badge-warning">Copying starts paused</span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={researching}
            onClick={() => void runHermesResearch(timeframe)}
          >
            <SparkleIcon size={15} />
            <span>{researching ? 'Querying GMGN…' : 'Refresh Live GMGN Data'}</span>
          </button>
        </div>
      </div>

      {/* Rules-Based Pipeline Bar */}
      <div className="bento-card">
        <div className="section-heading" style={{ marginBottom: '0.75rem' }}>
          <div>
            <p className="eyebrow">Plexi Rules-Based Scoring Pipeline</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.35rem' }}>
              <span className="badge">1. Live GMGN Top Traders</span>
              <span className="badge">2. Liquidity ≥ $10k &amp; Profit &gt; 0</span>
              <span className="badge">3. Weighted Risk &amp; Win-Rate Score</span>
              <span className="badge badge-success">4. Top 10 Ranked</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="pill-tabs" role="group" aria-label="Research timeframe">
              {(['1d', '7d', '30d'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`pill-tab${timeframe === tf ? ' active' : ''}`}
                  style={{ textTransform: 'uppercase' }}
                  onClick={() => void runHermesResearch(tf)}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.65rem' }}>
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            Source: <strong>{source === 'gmgn_mcp' ? 'Live GMGN MCP' : 'Unavailable (Live GMGN MCP Required)'}</strong>
            {observedAt ? ` · Updated ${new Date(observedAt).toLocaleString()}` : ''}
          </span>
          <div className="chip-row" role="group" aria-label="Sort traders">
            {([
              ['rank', 'Plexi Rank'],
              ['return', 'Highest Return'],
              ['winRate', 'Win Rate'],
              ['volume', 'Volume'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`chip${sortBy === key ? ' active' : ''}`}
                onClick={() => setSortBy(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && <div className="alert" role="status"><span>{notice}</span></div>}
      {error && (
        <div className="notice" role="alert">
          <span>{error}</span>
          <div className="button-row" style={{ marginBottom: 0 }}>
            <button type="button" className="btn btn-primary" disabled={researching} onClick={() => void runHermesResearch(timeframe)}>
              Generate Top 10 Snapshot
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void load()}>Retry</button>
          </div>
        </div>
      )}

      {age > 36 * 60 * 60 * 1000 && (
        <div className="notice" role="status">
          <span>This snapshot is over 36 hours old. Run GMGN + Plexi Research to refresh rankings.</span>
        </div>
      )}

      {rows.length > 0 && (
        <div className="tx-bento-grid" aria-label="Top 10 trader summary">
          <div className="tx-bento-tile">
            <span className="muted" style={{ fontSize: '0.72rem' }}>Avg Win Rate</span>
            <strong className="tabular" style={{ fontSize: '1.15rem', color: 'var(--success)' }}>
              {avgWinRate.toFixed(0)}%
            </strong>
          </div>
          <div className="tx-bento-tile">
            <span className="muted" style={{ fontSize: '0.72rem' }}>
              Avg Max Drawdown
              <InfoTip label="Max Drawdown" text="Largest peak-to-trough drop recorded for these traders." />
            </span>
            <strong className="tabular" style={{ fontSize: '1.15rem', color: 'var(--danger)' }}>
              -{avgDrawdown.toFixed(1)}%
            </strong>
          </div>
          <div className="tx-bento-tile">
            <span className="muted" style={{ fontSize: '0.72rem' }}>Tracked Volume</span>
            <strong className="tabular" style={{ fontSize: '1.15rem', color: 'var(--accent)' }}>
              {compactUsd(totalVol)}
            </strong>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid" role="status" aria-label="Loading recommendations">
          <div className="bento-card"><div className="skeleton-line" style={{ height: 130 }} /></div>
          <div className="bento-card"><div className="skeleton-line" style={{ height: 130 }} /></div>
          <div className="bento-card"><div className="skeleton-line" style={{ height: 130 }} /></div>
        </div>
      ) : sortedRows.length === 0 ? (
        <div className="bento-card" style={{ textAlign: 'center', padding: '2rem 1.25rem' }}>
          <h2 className="card-title" style={{ marginBottom: '0.4rem' }}>Live GMGN Trader Research Unavailable</h2>
          <p className="muted" style={{ marginBottom: '1rem', maxWidth: 520, marginInline: 'auto' }}>
            No live GMGN trader snapshot is available right now. Connect live GMGN MCP credentials (<code>GMGN_MCP_ENDPOINT</code> and <code>GMGN_MCP_API_KEY</code>) on the API server to fetch and rank real Solana traders.
          </p>
          <button type="button" className="btn btn-primary" disabled={researching} onClick={() => void runHermesResearch(timeframe)}>
            <SparkleIcon size={15} />
            <span>{researching ? 'Checking GMGN…' : 'Retry Live GMGN Fetch'}</span>
          </button>
        </div>
      ) : (
        <div className="grid">
          {sortedRows.map((row) => {
            const isPodium = row.rank <= 3;
            return (
              <article
                key={row.walletAddress}
                className="bento-card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.85rem',
                  borderColor: isPodium ? 'var(--accent)' : undefined,
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                      <span
                        className="yellow-icon-orb"
                        style={{
                          background: isPodium ? 'var(--accent)' : 'var(--surface-alt)',
                          color: isPodium ? '#090a0c' : 'var(--text)',
                        }}
                      >
                        #{row.rank}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong className="tabular" style={{ display: 'block', fontSize: '0.92rem' }}>
                          {row.walletAddress.slice(0, 6)}…{row.walletAddress.slice(-4)}
                        </strong>
                        <small className="muted" style={{ fontSize: '0.73rem' }}>
                          Plexi Score {row.score.toFixed(3)} · {row.sampleSize} trades
                        </small>
                      </div>
                    </div>
                    <CopyButton value={row.walletAddress} label="Copy" />
                  </div>

                  {row.strategyLabels && row.strategyLabels.length > 0 && (
                    <div className="chip-row" style={{ marginBottom: '0.65rem' }}>
                      {row.strategyLabels.map((lbl) => (
                        <span key={lbl} className="badge">{lbl}</span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem', marginBottom: '0.65rem' }}>
                    <div className="tx-bento-tile">
                      <span className="muted" style={{ fontSize: '0.7rem' }}>Realized Return</span>
                      <strong className="tabular" style={{ color: 'var(--success)', fontSize: '1.08rem' }}>
                        +{row.realizedReturn.toFixed(1)}%
                      </strong>
                    </div>
                    <div className="tx-bento-tile">
                      <span className="muted" style={{ fontSize: '0.7rem' }}>Win Rate / Max DD</span>
                      <strong className="tabular" style={{ fontSize: '0.96rem' }}>
                        {(row.winRate * 100).toFixed(0)}% · <span style={{ color: 'var(--danger)' }}>-{row.maxDrawdown.toFixed(1)}%</span>
                      </strong>
                    </div>
                    <div className="tx-bento-tile">
                      <span className="muted" style={{ fontSize: '0.7rem' }}>Volume / Liquidity</span>
                      <strong className="tabular" style={{ fontSize: '0.88rem' }}>
                        {compactUsd(row.volumeUsd)} / {compactUsd(row.liquidityUsd)}
                      </strong>
                    </div>
                    <div className="tx-bento-tile">
                      <span className="muted" style={{ fontSize: '0.7rem' }}>Avg Hold</span>
                      <strong className="tabular" style={{ fontSize: '0.88rem' }}>
                        {row.holdingPeriodHours ? `${row.holdingPeriodHours.toFixed(1)}h` : '—'}
                      </strong>
                    </div>
                  </div>

                  {row.hermesThesis && (
                    <p className="muted" style={{ fontSize: '0.78rem', lineHeight: 1.45, margin: 0 }}>
                      {row.hermesThesis}
                    </p>
                  )}
                </div>

                <Link
                  href={`/strategies?copyWallet=${encodeURIComponent(row.walletAddress)}`}
                  className={`btn ${isPodium ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ width: '100%' }}
                >
                  Copy Trader (Starts Paused) →
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
