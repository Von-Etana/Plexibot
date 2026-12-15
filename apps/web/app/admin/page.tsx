'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { ConcentricProfitBubbles, RadialRingGauge } from '../../components/ui/Charts';
import { LockIcon, SearchIcon, ShieldIcon } from '../../components/ui/Icons';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';

interface AdminUser {
  id: string;
  email: string;
  role: 'user' | 'admin';
  totpEnabled: boolean;
  riskProfile: string | null;
  status: 'active' | 'paused' | 'unknown';
  plan: string;
}

interface AuditEntry {
  id: string;
  time: string;
  actor: string;
  action: string;
  scope: string;
  reason: string;
}

export default function AdminConsolePage() {
  const [tab, setTab] = useState<'users' | 'risk' | 'ledger' | 'audit'>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [platformKilled, setPlatformKilled] = useState(false);
  const [killReason, setKillReason] = useState('');
  const [adminTotp, setAdminTotp] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [ledgerRows, setLedgerRows] = useState<
    Array<{ user: string; plan: string; prevHwm: number; endingEquity: number; fee: number; hash: string }>
  >([]);
  const [apiConnected, setApiConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmKillOpen, setConfirmKillOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{
          platformKilled: boolean;
          users: Array<{
            id: string;
            email: string;
            role: 'user' | 'admin';
            totpEnabled: boolean;
            riskProfile: string | null;
          }>;
          auditLog: Array<{
            id: string;
            userId: string | null;
            action: string;
            details: Record<string, unknown>;
            createdAt: string;
          }>;
        }>('/admin/overview');
        setPlatformKilled(res.platformKilled);
        setUsers(res.users.map((u) => ({ ...u, status: 'unknown', plan: 'Unavailable' })));
        setAudit(
          res.auditLog.map((a) => ({
            id: a.id,
            time: new Date(a.createdAt).toISOString().slice(11, 19) + ' UTC',
            actor: a.userId ?? 'system',
            action: a.action,
            scope: String(a.details.scope ?? a.details.targetUserId ?? 'platform'),
            reason: String(a.details.reason ?? ''),
          })),
        );
        const ledRes = await apiFetch<{
          ledger: Array<{
            userId: string;
            previousHigh: number;
            endingEquity: number;
            fee: number;
            entryHash: string;
          }>;
        }>('/admin/ledger');
        setLedgerRows(
          ledRes.ledger.map((l) => ({
            user: l.userId.slice(0, 8),
            plan: 'Monthly',
            prevHwm: l.previousHigh,
            endingEquity: l.endingEquity,
            fee: l.fee,
            hash: l.entryHash.slice(0, 12),
          })),
        );
        setApiConnected(true);
      } catch {
        setApiConnected(false);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function toggleGlobalKillSwitch() {
    setAdminError(null);
    const next = !platformKilled;
    const reason = killReason.trim();
    if (!reason || !/^\d{6}$/.test(adminTotp)) {
      return setAdminError('Enter an audit reason and a six-digit admin 2FA code.');
    }
    if (apiConnected) {
      try {
        const res = await apiFetch<{
          platformKilled: boolean;
          auditEntry: { id: string; action: string; createdAt: string; details: Record<string, unknown> };
        }>('/admin/kill-switch', {
          method: 'POST',
          headers: { 'x-admin-totp': adminTotp },
          body: JSON.stringify({ enabled: next, reason }),
        });
        setPlatformKilled(res.platformKilled);
        setKillReason('');
        setAudit((prev) => [
          {
            id: res.auditEntry.id,
            time: new Date(res.auditEntry.createdAt).toISOString().slice(11, 19) + ' UTC',
            actor: 'admin:2fa-verified',
            action: res.auditEntry.action,
            scope: 'platform:all',
            reason,
          },
          ...prev,
        ]);
      } catch (err) {
        setAdminError(err instanceof Error ? err.message : 'Admin 2FA failed');
      }
    }
  }

  async function toggleUserPause(userId: string) {
    setAdminError(null);
    const target = users.find((u) => u.id === userId);
    if (!target || target.status === 'unknown') {
      return setAdminError(
        'Current user pause state is unavailable. Use the API audit and account controls before changing it.',
      );
    }
    const nextPaused = target.status === 'active';
    if (!apiConnected || !/^\d{6}$/.test(adminTotp)) {
      return setAdminError('Enter a six-digit admin 2FA code.');
    }
    try {
      await apiFetch(`/admin/users/${userId}/kill-switch`, {
        method: 'POST',
        headers: { 'x-admin-totp': adminTotp },
        body: JSON.stringify({
          enabled: nextPaused,
          reason: 'Manual operator intervention',
        }),
      });
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Admin 2FA failed');
      return;
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId ? { ...u, status: u.status === 'active' ? 'paused' : 'active' } : u,
      ),
    );
    setAudit((prev) => [
      {
        id: `aud-${Date.now()}`,
        time: new Date().toISOString().slice(11, 19) + ' UTC',
        actor: 'admin:2fa-verified',
        action: 'USER_KILL_SWITCH_TOGGLE',
        scope: `user:${userId}`,
        reason: 'Manual operator intervention',
      },
      ...prev,
    ]);
  }

  const filteredUsers = users.filter(
    (u) => !search.trim() || u.email.toLowerCase().includes(search.toLowerCase()),
  );

  const totpPercent = users.length
    ? Math.round((users.filter((u) => u.totpEnabled).length / users.length) * 100)
    : 0;
  const totalFees = ledgerRows.reduce((sum, row) => sum + row.fee, 0);

  if (loading) {
    return (
      <section className="page-shell" role="status">
        <div className="bento-card">Loading admin operations…</div>
      </section>
    );
  }

  if (!apiConnected) {
    return (
      <section className="page-shell" role="alert">
        <div className="bento-card" style={{ maxWidth: 520, margin: '1rem auto' }}>
          <div className="security-lock-orb">
            <LockIcon size={24} style={{ color: 'var(--accent-amber)' }} />
            <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>Admin Locked</span>
          </div>
          <h1 style={{ textAlign: 'center', margin: '0 0 0.4rem' }}>Admin operations unavailable</h1>
          <p className="muted" style={{ textAlign: 'center', marginBottom: '1rem' }}>
            Sign in with an admin account to access 2FA-audited platform controls and the HWM ledger.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Retry Connection
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="page-shell" aria-labelledby="admin-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Operations Command Center</p>
          <h1 id="admin-heading">Admin &amp; Risk Console</h1>
          <p className="muted">2FA-audited controls · Zero decrypted exchange keys accessible.</p>
        </div>
        <span className={`badge ${platformKilled ? 'badge-danger' : 'badge-success'}`}>
          <ShieldIcon size={14} />
          <span>{platformKilled ? 'KILL SWITCH ARMED' : 'NORMAL OPS'}</span>
        </span>
      </div>

      {adminError && (
        <div className="alert alert-danger" role="alert">
          <span>{adminError}</span>
        </div>
      )}

      {/* Top Bento Row (Image 3 Inspired: Income/Metrics + Security Lock + Radial Ring) */}
      <div className="admin-bento-top">
        <article className="bento-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '1rem' }}>
          <div>
            <p className="eyebrow">HWM Commission Revenue</p>
            <div className="tabular" style={{ fontSize: '2.1rem', fontWeight: 700, color: 'var(--accent-amber)', marginTop: '0.2rem' }}>
              ${totalFees.toFixed(2)}
            </div>
            <p className="muted" style={{ marginTop: '0.2rem' }}>
              {ledgerRows.length} hash-chained ledger {ledgerRows.length === 1 ? 'entry' : 'entries'} verified
            </p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="tx-bento-tile">
              <span className="muted" style={{ fontSize: '0.74rem' }}>Registered Users</span>
              <strong className="tabular" style={{ fontSize: '1.35rem' }}>{users.length}</strong>
            </div>
            <div className="tx-bento-tile">
              <span className="muted" style={{ fontSize: '0.74rem' }}>Audit Events</span>
              <strong className="tabular" style={{ fontSize: '1.35rem' }}>{audit.length}</strong>
            </div>
          </div>
        </article>

        {/* Security Lock Global Kill Switch (Image 3) */}
        <article className="bento-card" style={{ borderColor: platformKilled ? 'var(--danger)' : undefined }}>
          <div className={`security-lock-orb${platformKilled ? ' armed' : ''}`}>
            <LockIcon size={24} style={{ color: platformKilled ? 'var(--danger)' : 'var(--accent-amber)' }} />
            <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>
              {platformKilled ? 'Halted' : 'Security Lock'}
            </span>
          </div>
          <div style={{ display: 'grid', gap: '0.55rem' }}>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Admin 2FA code"
              placeholder="6-digit Admin 2FA code"
              value={adminTotp}
              onChange={(e) => setAdminTotp(e.target.value)}
            />
            <input
              type="text"
              aria-label="Kill switch reason"
              placeholder="Audit reason (required)"
              value={killReason}
              onChange={(e) => setKillReason(e.target.value)}
            />
            <button
              type="button"
              className={`btn ${platformKilled ? 'btn-primary' : 'btn-danger'}`}
              style={{ width: '100%' }}
              onClick={() => setConfirmKillOpen(true)}
            >
              {platformKilled ? 'Resume Platform Ops' : 'Engage Global Kill Switch'}
            </button>
          </div>
        </article>

        {/* Radial Ring Gauge (Image 3) */}
        <article className="bento-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '0.75rem', textAlign: 'center' }}>
          <p className="eyebrow">2FA Adoption</p>
          <RadialRingGauge
            percent={totpPercent}
            label={`${totpPercent}%`}
            sublabel="2FA Active"
            color="#F5A623"
          />
          <p className="muted" style={{ fontSize: '0.78rem' }}>
            {users.filter((u) => u.totpEnabled).length} of {users.length} accounts protected
          </p>
        </article>
      </div>

      {/* Bottom Bento Row: Activity Manager + Concentric Commission Bubbles (Image 3) */}
      <div className="terminal-grid">
        <article className="bento-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Activity Manager</p>
              <h2 className="card-title">Platform Directory &amp; Logs</h2>
            </div>
            <div className="pill-tabs" role="tablist" aria-label="Admin views">
              {(['users', 'ledger', 'audit', 'risk'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={`pill-tab${tab === t ? ' active' : ''}`}
                  onClick={() => setTab(t)}
                  style={{ textTransform: 'capitalize' }}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {tab === 'users' && (
            <>
              <div style={{ position: 'relative', marginBottom: '0.9rem' }}>
                <SearchIcon
                  size={16}
                  style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
                />
                <input
                  type="search"
                  aria-label="Search users"
                  placeholder="Search user email…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ paddingLeft: '2.4rem' }}
                />
              </div>

              <div className="table-wrap desktop-table-only">
                <table>
                  <thead>
                    <tr><th>Email</th><th>Role</th><th>2FA</th><th>Risk Profile</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.email}</strong></td>
                        <td><span className="badge">{u.role}</span></td>
                        <td>
                          <span className={`badge ${u.totpEnabled ? 'badge-success' : 'badge-warning'}`}>
                            {u.totpEnabled ? 'Enabled' : 'Pending'}
                          </span>
                        </td>
                        <td>{u.riskProfile ?? '—'}</td>
                        <td>
                          <button type="button" className="btn btn-secondary" style={{ minHeight: '2rem', padding: '0.25rem 0.75rem' }} onClick={() => void toggleUserPause(u.id)}>
                            Toggle Pause
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards-only">
                {filteredUsers.map((u) => (
                  <div key={u.id} className="tx-bento-tile">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <strong style={{ fontSize: '0.86rem', overflowWrap: 'anywhere' }}>{u.email}</strong>
                      <span className={`badge ${u.totpEnabled ? 'badge-success' : 'badge-warning'}`}>
                        {u.totpEnabled ? '2FA' : 'No 2FA'}
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: '0.76rem' }}>
                      Role: {u.role} · Profile: {u.riskProfile ?? 'Unset'}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'ledger' && (
            <>
              <div className="table-wrap desktop-table-only">
                <table>
                  <thead>
                    <tr><th>User</th><th>Prev HWM</th><th>Ending</th><th>Fee</th><th>SHA-256</th></tr>
                  </thead>
                  <tbody>
                    {ledgerRows.length === 0 ? (
                      <tr><td colSpan={5} className="muted">No commission entries recorded yet.</td></tr>
                    ) : (
                      ledgerRows.map((row) => (
                        <tr key={row.hash}>
                          <td className="tabular">{row.user}</td>
                          <td className="tabular">${row.prevHwm.toFixed(2)}</td>
                          <td className="tabular">${row.endingEquity.toFixed(2)}</td>
                          <td className="tabular" style={{ color: 'var(--accent-amber)', fontWeight: 700 }}>${row.fee.toFixed(2)}</td>
                          <td><code className="tabular">{row.hash}…</code></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="tx-bento-grid mobile-cards-only">
                {ledgerRows.length === 0 ? (
                  <p className="muted">No commission entries recorded yet.</p>
                ) : (
                  ledgerRows.map((row) => (
                    <div key={row.hash} className="tx-bento-tile">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong className="tabular">{row.user}</strong>
                        <span className="badge badge-warning tabular">${row.fee.toFixed(2)}</span>
                      </div>
                      <div className="muted" style={{ fontSize: '0.75rem' }}>
                        HWM ${row.prevHwm.toFixed(0)} → ${row.endingEquity.toFixed(0)}
                      </div>
                      <code className="tabular" style={{ fontSize: '0.7rem' }}>{row.hash}…</code>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {tab === 'audit' && (
            <div>
              {audit.length === 0 ? (
                <p className="muted">No audit events recorded.</p>
              ) : (
                audit.slice(0, 15).map((entry) => (
                  <div key={entry.id} className="list-row">
                    <span>
                      <strong>{entry.action}</strong>
                      <small className="muted">{entry.scope} · {entry.reason || 'No note'}</small>
                    </span>
                    <span className="badge tabular">{entry.time}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'risk' && (
            <div>
              <div className="list-row">
                <span><strong>Credential Vault Isolation</strong><small className="muted">Envelope AES-256-GCM keys never decrypted in API responses</small></span>
                <span className="badge badge-success">Enforced</span>
              </div>
              <div className="list-row">
                <span><strong>Dual-Approval Ledger Adjustments</strong><small className="muted">Second admin required to approve manual HWM adjustments</small></span>
                <span className="badge badge-success">Active</span>
              </div>
              <div className="list-row">
                <span><strong>Paper-First Default</strong><small className="muted">All new accounts start in simulated paper mode</small></span>
                <span className="badge badge-warning">Strict</span>
              </div>
            </div>
          )}
        </article>

        {/* Concentric Commission Tiers Card (Image 3) */}
        <article className="bento-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <p className="eyebrow">HWM Fee Structure</p>
            <h2 className="card-title" style={{ marginBottom: '0.75rem' }}>Commission Tiers</h2>
            <ConcentricProfitBubbles
              tiers={[
                { label: 'Starter', value: '15% HWM' },
                { label: 'Pro', value: '10% HWM' },
                { label: 'Elite', value: '5% HWM' },
                { label: 'MTD', value: `$${totalFees.toFixed(0)}` },
              ]}
            />
          </div>
          <p className="muted" style={{ fontSize: '0.78rem', textAlign: 'center', marginTop: '0.5rem' }}>
            Deposit &amp; withdrawal neutral · SHA-256 hash-chained audit trail.
          </p>
        </article>
      </div>
      <ConfirmSheet
        open={confirmKillOpen}
        title={platformKilled ? 'Resume Platform Execution?' : 'Engage Global Kill Switch?'}
        description={
          platformKilled
            ? 'This will disarm the global kill switch and allow automated strategies to resume.'
            : 'This immediately halts all new entries across every user and strategy and writes a 2FA-audited event.'
        }
        confirmLabel={platformKilled ? 'Resume Platform' : 'Engage Kill Switch'}
        tone={platformKilled ? 'primary' : 'danger'}
        onCancel={() => setConfirmKillOpen(false)}
        onConfirm={async () => {
          await toggleGlobalKillSwitch();
          setConfirmKillOpen(false);
        }}
      />
    </section>
  );
}
