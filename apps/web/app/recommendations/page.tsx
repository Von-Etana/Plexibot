'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

type Recommendation = {
  walletAddress: string;
  rank: number;
  score: number;
  realizedReturn: number;
  maxDrawdown: number;
  winRate: number;
  sampleSize: number;
};

export default function RecommendationsPage() {
  const [rows, setRows] = useState<Recommendation[]>([]);
  const [observedAt, setObservedAt] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch<{ recommendations: Recommendation[]; observedAt: string }>('/solana/recommendations');
      setRows(result.recommendations);
      setObservedAt(result.observedAt);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : 'Recommendations unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const age = observedAt ? Date.now() - new Date(observedAt).getTime() : 0;

  return (
    <section className="page-shell" aria-labelledby="rec-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Plexi Research Leaderboard</p>
          <h1 id="rec-heading">Wallet Ideas</h1>
          <p className="muted">Historical performance helps you research Solana wallets. It does not guarantee future returns.</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <span className="badge badge-warning">Copying starts paused</span>
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>Refresh</button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="btn" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {age > 36 * 60 * 60 * 1000 && (
        <div className="notice" role="status">
          This snapshot is over 36 hours old. Verify recent on-chain activity before following a wallet.
        </div>
      )}

      {loading ? (
        <div className="grid" role="status" aria-label="Loading recommendations">
          <div className="bento-card"><div className="skeleton-line" style={{ height: 110 }} /></div>
          <div className="bento-card"><div className="skeleton-line" style={{ height: 110 }} /></div>
        </div>
      ) : rows.length === 0 ? (
        <div className="bento-card">
          <p className="muted">No qualified wallets are available in the latest snapshot.</p>
        </div>
      ) : (
        <div className="grid">
          {rows.map((row) => (
            <article key={row.walletAddress} className="bento-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.9rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.7rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span className="yellow-icon-orb" style={{ background: row.rank <= 3 ? 'var(--accent)' : 'var(--surface-alt)', color: row.rank <= 3 ? '#090a0c' : 'var(--text)' }}>
                      #{row.rank}
                    </span>
                    <div>
                      <strong className="tabular" style={{ display: 'block', fontSize: '0.92rem' }}>
                        {row.walletAddress.slice(0, 6)}…{row.walletAddress.slice(-4)}
                      </strong>
                      <small className="muted" style={{ fontSize: '0.73rem' }}>
                        Score {row.score.toFixed(3)} · {row.sampleSize} trades
                      </small>
                    </div>
                  </div>
                  <span className="badge badge-success tabular">{(row.winRate * 100).toFixed(0)}% WR</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                  <div className="tx-bento-tile">
                    <span className="muted" style={{ fontSize: '0.72rem' }}>Realized Return</span>
                    <strong className="tabular" style={{ color: row.realizedReturn >= 0 ? 'var(--success)' : 'var(--danger)', fontSize: '1.1rem' }}>
                      {row.realizedReturn >= 0 ? '+' : ''}{row.realizedReturn.toFixed(1)}%
                    </strong>
                  </div>
                  <div className="tx-bento-tile">
                    <span className="muted" style={{ fontSize: '0.72rem' }}>Max Drawdown</span>
                    <strong className="tabular" style={{ color: 'var(--danger)', fontSize: '1.1rem' }}>
                      {row.maxDrawdown.toFixed(1)}%
                    </strong>
                  </div>
                </div>
              </div>

              <Link
                href={`/strategies?copyWallet=${encodeURIComponent(row.walletAddress)}`}
                className="btn btn-primary"
                style={{ width: '100%' }}
              >
                Copy Safely (Starts Paused) →
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
