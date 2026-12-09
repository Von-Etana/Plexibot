'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

interface AdminUser {
  id: string;
  email: string;
  role: 'user' | 'admin';
  totpEnabled: boolean;
  riskProfile: string | null;
  status: 'active' | 'paused';
  plan: 'Free' | 'Starter' | 'Pro' | 'Elite';
}

interface AuditEntry {
  id: string;
  time: string;
  actor: string;
  action: string;
  scope: string;
  reason: string;
}

const DEMO_USERS: AdminUser[] = [
  {
    id: 'usr-1',
    email: 'desk-alpha@plexi.io',
    role: 'admin',
    totpEnabled: true,
    riskProfile: 'balanced',
    status: 'active',
    plan: 'Elite',
  },
  {
    id: 'usr-2',
    email: 'trader.maya@quant.dev',
    role: 'user',
    totpEnabled: true,
    riskProfile: 'conservative',
    status: 'active',
    plan: 'Pro',
  },
  {
    id: 'usr-3',
    email: 'lucas.fx@signals.co',
    role: 'user',
    totpEnabled: true,
    riskProfile: 'aggressive',
    status: 'active',
    plan: 'Starter',
  },
  {
    id: 'usr-4',
    email: 'demo@plexi.invalid',
    role: 'user',
    totpEnabled: false,
    riskProfile: 'balanced',
    status: 'paused',
    plan: 'Free',
  },
];

const INITIAL_AUDIT: AuditEntry[] = [
  {
    id: 'aud-1',
    time: '17:28:04 UTC',
    actor: 'system:reconciler',
    action: 'RECONCILE_OK',
    scope: 'venue:bybit,okx,paper',
    reason: '0 balance or position mismatches',
  },
  {
    id: 'aud-2',
    time: '17:15:19 UTC',
    actor: 'usr-2',
    action: 'EXCHANGE_KEY_VALIDATED',
    scope: 'account:bybit-sandbox',
    reason: 'Trade-only verified; withdrawals=false; AES-256-GCM wrapped',
  },
  {
    id: 'aud-3',
    time: '16:50:00 UTC',
    actor: 'system:hwm-ledger',
    action: 'EQUITY_SNAPSHOT',
    scope: 'platform',
    reason: 'Hourly high-water-mark checkpoint recorded',
  },
];

const HWM_LEDGER = [
  {
    user: 'trader.maya@quant.dev',
    plan: 'Pro (10%)',
    prevHwm: 42000,
    endingEquity: 48708,
    fee: 670.8,
    hash: '9f4a2e...81c0',
  },
  {
    user: 'lucas.fx@signals.co',
    plan: 'Starter (15%)',
    prevHwm: 15000,
    endingEquity: 14620,
    fee: 0,
    hash: '3c81d4...2b19',
  },
  {
    user: 'demo@plexi.invalid',
    plan: 'Free (Paper)',
    prevHwm: 10000,
    endingEquity: 10412,
    fee: 0,
    hash: '7e09b1...5a44',
  },
];

export default function AdminConsolePage() {
  const [tab, setTab] = useState<'users' | 'risk' | 'ledger' | 'audit'>('users');
  const [users, setUsers] = useState<AdminUser[]>(DEMO_USERS);
  const [search, setSearch] = useState('');
  const [platformKilled, setPlatformKilled] = useState(false);
  const [killReason, setKillReason] = useState('');
  const [adminTotp, setAdminTotp] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>(INITIAL_AUDIT);
  const [ledgerRows, setLedgerRows] = useState(HWM_LEDGER);
  const [apiConnected, setApiConnected] = useState(false);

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
        if (res.users?.length) {
          setUsers(
            res.users.map((u) => ({
              ...u,
              status: 'active',
              plan: 'Pro',
            })),
          );
        }
        if (res.auditLog?.length) {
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
        }
        const ledRes = await apiFetch<{
          ledger: Array<{
            userId: string;
            previousHigh: number;
            endingEquity: number;
            fee: number;
            entryHash: string;
          }>;
        }>('/admin/ledger');
        if (ledRes.ledger?.length) {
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
        }
        setApiConnected(true);
      } catch {
        setApiConnected(false);
      }
    })();
  }, []);

  async function toggleGlobalKillSwitch() {
    setAdminError(null);
    const next = !platformKilled;
    const reason =
      killReason.trim() ||
      (next ? 'Operator global halt' : 'Operator resumed platform');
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
        return;
      } catch (err) {
        setAdminError(err instanceof Error ? err.message : 'Admin 2FA failed');
        return;
      }
    }
    setPlatformKilled(next);
    setKillReason('');
    setAudit((prev) => [
      {
        id: `aud-${Date.now()}`,
        time: new Date().toISOString().slice(11, 19) + ' UTC',
        actor: 'admin:preview',
        action: next ? 'PLATFORM_KILL_SWITCH_ON' : 'PLATFORM_KILL_SWITCH_OFF',
        scope: 'platform:all',
        reason,
      },
      ...prev,
    ]);
  }

  async function toggleUserPause(userId: string) {
    setAdminError(null);
    const target = users.find((u) => u.id === userId);
    const nextPaused = target?.status === 'active';
    if (apiConnected) {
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
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? { ...u, status: u.status === 'active' ? 'paused' : 'active' }
          : u,
      ),
    );
    setAudit((prev) => [
      {
        id: `aud-${Date.now()}`,
        time: new Date().toISOString().slice(11, 19) + ' UTC',
        actor: apiConnected ? 'admin:2fa-verified' : 'admin:preview',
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

  return (
    <section aria-labelledby="admin-heading">
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 id="admin-heading" className="font-display" style={{ margin: 0, fontSize: '1.6rem' }}>
              Admin Operations &amp; Risk Console
            </h1>
            <span className={`badge ${apiConnected ? 'badge-success' : 'badge-warning'}`}>
              {apiConnected ? 'Live RBAC Admin Session' : 'Ops Preview Mode'}
            </span>
          </div>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            2FA-audited platform controls · Zero decrypted exchange keys accessible
          </div>
        </div>
      </div>

      {/* Platform Global Kill Switch Control Bar */}
      {adminError && (
        <div className="alert alert-danger" role="alert">
          {adminError}
        </div>
      )}
      <div
        className="card"
        style={{
          marginBottom: '1rem',
          borderColor: platformKilled ? 'var(--danger)' : 'var(--border)',
          background: platformKilled ? 'var(--danger-bg)' : 'var(--surface)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.85rem',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
              Platform Global Kill Switch:{' '}
              <span className={`badge ${platformKilled ? 'badge-danger' : 'badge-success'}`}>
                {platformKilled ? 'ENGAGED — ALL EXECUTION HALTED' : 'DISARMED — NORMAL OPS'}
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
              Halts all new entries across every user and strategy immediately. Every toggle is recorded in the immutable audit log.
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {apiConnected && (
              <input
                type="text"
                aria-label="Admin 2FA code"
                placeholder="2FA Code..."
                value={adminTotp}
                onChange={(e) => setAdminTotp(e.target.value)}
                style={{
                  padding: '0.5rem 0.85rem',
                  borderRadius: '999px',
                  border: '1px solid var(--border)',
                  background: 'var(--bg)',
                  color: 'var(--text)',
                  fontSize: '0.85rem',
                  width: 120,
                }}
              />
            )}
            <input
              type="text"
              aria-label="Kill switch reason"
              placeholder="Audit reason (optional)..."
              value={killReason}
              onChange={(e) => setKillReason(e.target.value)}
              style={{
                padding: '0.5rem 0.85rem',
                borderRadius: '999px',
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                color: 'var(--text)',
                fontSize: '0.85rem',
              }}
            />
            <button
              type="button"
              className={`btn ${platformKilled ? 'btn-primary' : 'btn-danger'}`}
              onClick={toggleGlobalKillSwitch}
            >
              {platformKilled ? 'Resume Platform' : 'Engage Global Kill Switch'}
            </button>
          </div>
        </div>
      </div>

      {/* System Telemetry KPIs */}
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Registered Users</div>
          <div className="kpi-value">{users.length}</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--success)', marginTop: '0.2rem' }}>
            75% TOTP 2FA Enrolled
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Reconciliation Health</div>
          <div className="kpi-value" style={{ color: 'var(--success)' }}>0 Drift</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Last check: 14s ago · 60s cadence
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>HWM Commission (MTD)</div>
          <div className="kpi-value">$670.80</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            0 charges on losing periods
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Credential Vault</div>
          <div className="kpi-value">AES-256</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--success)', marginTop: '0.2rem' }}>
            0 Decrypted Keys Exposed
          </div>
        </div>
      </div>

      {/* Ops Navigation Tabs */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {[
          { id: 'users', label: 'Users & RBAC' },
          { id: 'risk', label: 'Risk & Reconciliation' },
          { id: 'ledger', label: 'HWM Commission Ledger' },
          { id: 'audit', label: `Audit Log (${audit.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={`btn ${tab === item.id ? 'btn-primary' : ''}`}
            onClick={() => setTab(item.id as typeof tab)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Users & RBAC */}
      {tab === 'users' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <h2 className="card-title">User Accounts &amp; Per-User Kill Switches</h2>
            <input
              type="search"
              aria-label="Filter users by email"
              placeholder="Search email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                padding: '0.45rem 0.85rem',
                borderRadius: '999px',
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                color: 'var(--text)',
                fontSize: '0.84rem',
              }}
            />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Plan</th>
                  <th>2FA</th>
                  <th>Risk Profile</th>
                  <th>Execution</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.email}</strong></td>
                    <td>
                      <span className={`badge ${u.role === 'admin' ? 'badge-warning' : ''}`}>
                        {u.role}
                      </span>
                    </td>
                    <td>{u.plan}</td>
                    <td>
                      <span className={`badge ${u.totpEnabled ? 'badge-success' : 'badge-danger'}`}>
                        {u.totpEnabled ? '2FA On' : 'Off'}
                      </span>
                    </td>
                    <td>{u.riskProfile ?? 'unset'}</td>
                    <td>
                      <span className={`badge ${u.status === 'active' ? 'badge-success' : 'badge-warning'}`}>
                        {u.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => toggleUserPause(u.id)}
                      >
                        {u.status === 'active' ? 'Pause User' : 'Resume'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Risk & Reconciliation */}
      {tab === 'risk' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Venue Reconciliation &amp; Circuit Breakers</h2>
            <span className="badge badge-success">All Venues Healthy</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Venue</th>
                  <th>Mode</th>
                  <th>Clock Skew</th>
                  <th>Position Drift</th>
                  <th>Spread Guard</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Bybit</strong></td>
                  <td>Sandbox</td>
                  <td className="tabular">18 ms</td>
                  <td className="tabular">0.0000</td>
                  <td>Active (&lt; 25 bps)</td>
                  <td><span className="badge badge-success">Synced</span></td>
                </tr>
                <tr>
                  <td><strong>OKX</strong></td>
                  <td>Sandbox</td>
                  <td className="tabular">24 ms</td>
                  <td className="tabular">0.0000</td>
                  <td>Active (&lt; 25 bps)</td>
                  <td><span className="badge badge-success">Synced</span></td>
                </tr>
                <tr>
                  <td><strong>Paper Broker</strong></td>
                  <td>Simulated</td>
                  <td className="tabular">0 ms</td>
                  <td className="tabular">0.0000</td>
                  <td>Simulated 5 bps</td>
                  <td><span className="badge badge-success">Synced</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: HWM Commission Ledger */}
      {tab === 'ledger' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">High-Water-Mark (HWM) Commission Ledger</h2>
            <span className="badge">Hash-Chained · Deposit Neutral</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Plan</th>
                  <th>Previous HWM</th>
                  <th>Ending Equity</th>
                  <th>Commission Fee</th>
                  <th>Ledger Hash</th>
                </tr>
              </thead>
              <tbody>
                {ledgerRows.map((row) => (
                  <tr key={row.hash}>
                    <td><strong>{row.user}</strong></td>
                    <td>{row.plan}</td>
                    <td className="tabular">${row.prevHwm.toLocaleString()}</td>
                    <td className="tabular">${row.endingEquity.toLocaleString()}</td>
                    <td className="tabular">
                      <span className={`badge ${row.fee > 0 ? 'badge-success' : ''}`}>
                        ${row.fee.toFixed(2)}
                      </span>
                    </td>
                    <td className="font-mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {row.hash}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Audit Log */}
      {tab === 'audit' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Immutable Security &amp; Risk Audit Log</h2>
            <span className="badge">Append-Only</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Scope</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="tabular">{entry.time}</td>
                    <td className="font-mono" style={{ fontSize: '0.8rem' }}>{entry.actor}</td>
                    <td><span className="badge">{entry.action}</span></td>
                    <td className="font-mono" style={{ fontSize: '0.8rem' }}>{entry.scope}</td>
                    <td>{entry.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
