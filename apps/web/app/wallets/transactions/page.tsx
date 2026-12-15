'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { MiniSparkline } from '../../../components/ui/Charts';

const SOL = 'So11111111111111111111111111111111111111112';
type Tx = {
  id: string;
  kind: string;
  status: string;
  assetMint?: string;
  amountAtomic: string;
  plexiFeeAtomic: string;
  signature?: string | null;
  createdAt: string;
};

function amountLabel(value: string, mint?: string) {
  if (mint !== SOL) return `${value} atomic${mint ? ` · ${mint.slice(0, 6)}…` : ''}`;
  const atomic = BigInt(value);
  const whole = atomic / 1_000_000_000n;
  const fraction = (atomic % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return `${whole}${fraction ? `.${fraction}` : ''} SOL`;
}

export default function WalletTransactionsPage() {
  const [rows, setRows] = useState<Tx[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'confirmed' | 'failed'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows((await apiFetch<{ transactions: Tx[] }>('/solana/transactions')).transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load transactions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = statusFilter === 'all' ? rows : rows.filter((row) => row.status === statusFilter);

  return (
    <section className="page-shell" aria-labelledby="tx-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Wallet Activity</p>
          <h1 id="tx-heading">Transactions History</h1>
          <p className="muted">Review recorded swaps, withdrawals, fees, and on-chain signatures.</p>
        </div>
        <Link href="/wallets" className="btn btn-secondary">
          ← Back to Wallets
        </Link>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="btn" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      <div className="bento-card">
        <div className="section-heading">
          <div className="pill-tabs" role="group" aria-label="Filter transactions by status">
            {(['all', 'confirmed', 'pending', 'failed'] as const).map((status) => (
              <button
                key={status}
                type="button"
                className={`pill-tab${statusFilter === status ? ' active' : ''}`}
                style={{ textTransform: 'capitalize' }}
                onClick={() => setStatusFilter(status)}
              >
                {status}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {loading ? (
          <p className="muted" role="status">Loading transactions…</p>
        ) : shown.length === 0 ? (
          <p className="muted">No matching transactions.</p>
        ) : (
          <>
            <div className="table-wrap desktop-table-only">
              <table>
                <thead>
                  <tr><th>Type</th><th>Amount</th><th>Plexi Fee</th><th>Status</th><th>Signature</th><th>Time</th></tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id}>
                      <td style={{ textTransform: 'capitalize', fontWeight: 600 }}>{row.kind}</td>
                      <td className="tabular">{amountLabel(row.amountAtomic, row.assetMint)}</td>
                      <td className="tabular">{amountLabel(row.plexiFeeAtomic, row.assetMint)}</td>
                      <td>
                        <span
                          className={`badge ${
                            row.status === 'confirmed' ? 'badge-success' : row.status === 'failed' ? 'badge-danger' : 'badge-warning'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td>{row.signature ? <code className="tabular" title={row.signature}>{row.signature.slice(0, 12)}…</code> : '—'}</td>
                      <td className="muted">{new Date(row.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="tx-bento-grid mobile-cards-only">
              {shown.map((row, idx) => (
                <div key={row.id} className="tx-bento-tile">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                    <strong style={{ textTransform: 'capitalize', fontSize: '0.86rem' }}>{row.kind}</strong>
                    <span
                      className={`badge ${
                        row.status === 'confirmed' ? 'badge-success' : row.status === 'failed' ? 'badge-danger' : 'badge-warning'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <div className="tabular" style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                    {amountLabel(row.amountAtomic, row.assetMint)}
                  </div>
                  <MiniSparkline
                    values={[1, 1.02 + (idx % 3) * 0.02, 0.99, 1.04, 1.06]}
                    color={row.status === 'confirmed' ? '#2EE59D' : row.status === 'failed' ? '#FF6B4A' : '#F4DF56'}
                    height={26}
                  />
                  <small className="muted" style={{ fontSize: '0.7rem' }}>
                    {new Date(row.createdAt).toLocaleDateString()}
                  </small>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
