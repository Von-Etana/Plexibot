'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, getToken, setToken } from '../../lib/api';
import { EquityAreaChart, MiniSparkline } from '../../components/ui/Charts';
import { ArrowDownLeftIcon, ArrowUpRightIcon, BotIcon, RocketIcon, WalletIcon } from '../../components/ui/Icons';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';

type DashboardData = {
  summary: { equity: number; dailyPnl: number; openPositions: number; runningBots: number };
  bots: Array<{ id: string; strategyName: string; mode: string; venue: string; timeframe: string; status: 'running' | 'paused' }>;
  positions: Array<{ id: string; symbol: string; side: string; quantity: number; entryPrice: number; stopPrice: number; partialClosed?: boolean }>;
  fills: Array<{ id: string; symbol: string; side: string; quantity: number; price: number; createdAt: string }>;
  equityCurve: Array<{ equity: number; createdAt: string }>;
};

const TIMEFRAMES = ['1H', '1D', '1W', '1M', 'ALL'] as const;

function splitMoney(value: number) {
  const formatted = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const [whole, cents] = formatted.split('.');
  return { sign: value < 0 ? '-' : '', whole: `$${whole}`, cents: `.${cents}` };
}

const money = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export default function UserDashboardPage() {
  const [token, setAuthToken] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>('1D');
  const [botFilter, setBotFilter] = useState<'all' | 'running' | 'paused'>('all');
  const [confirmStopOpen, setConfirmStopOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDashboard(await apiFetch<DashboardData>('/dashboard'));
    } catch (err) {
      setDashboard(null);
      setError(err instanceof Error ? err.message : 'Unable to load your dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = getToken();
    setAuthToken(saved);
    if (saved) void loadDashboard();
    else setLoading(false);
  }, [loadDashboard]);

  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ sessionToken: string }>(
        authMode === 'login' ? '/auth/login' : '/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
        },
      );
      setToken(result.sessionToken);
      setAuthToken(result.sessionToken);
      if (authMode === 'register') {
        setNotice('Account created! Complete your 2-minute onboarding wizard to unlock all risk presets.');
      }
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleBot(id: string, status: 'running' | 'paused') {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/bots/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: status === 'running' ? 'paused' : 'running' }),
      });
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update this bot.');
    } finally {
      setBusy(false);
    }
  }

  async function stopBots() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/kill-switch', {
        method: 'POST',
        body: JSON.stringify({ enabled: true, reason: 'Dashboard emergency stop' }),
      });
      await loadDashboard();
      setNotice('Emergency stop request accepted. Check bot status below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Emergency stop failed.');
    } finally {
      setBusy(false);
    }
  }

  const equityParts = splitMoney(dashboard?.summary.equity ?? 0);
  const dailyPnl = dashboard?.summary.dailyPnl ?? 0;
  const pnlPct = dashboard?.summary.equity ? (dailyPnl / Math.max(1, dashboard.summary.equity)) * 100 : 0;

  const fullCurve = dashboard?.equityCurve ?? [];
  const curve =
    timeframe === '1H'
      ? fullCurve.slice(-6)
      : timeframe === '1D'
        ? fullCurve.slice(-14)
        : timeframe === '1W'
          ? fullCurve.slice(-30)
          : fullCurve;

  const tickerCards = dashboard
    ? [
        {
          title: 'Daily Net P&L',
          sub: '24H CHANGE',
          value: money(dailyPnl),
          delta: `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%`,
          positive: dailyPnl >= 0,
          spark: fullCurve.slice(-8).map((c) => c.equity),
          color: dailyPnl >= 0 ? '#2EE59D' : '#FF6B4A',
        },
        {
          title: 'Running Bots',
          sub: `${dashboard.bots.length} CONFIGURED`,
          value: String(dashboard.summary.runningBots),
          delta: dashboard.summary.runningBots > 0 ? 'Active' : 'Idle',
          positive: dashboard.summary.runningBots > 0,
          spark: [1, 1.1, 1.15, 1.12, 1.22, 1.28],
          color: '#F4DF56',
        },
        {
          title: 'Open Positions',
          sub: 'EXPOSURE',
          value: String(dashboard.summary.openPositions),
          delta: dashboard.summary.openPositions > 0 ? 'Live' : 'Flat',
          positive: true,
          spark: [0.95, 1.0, 1.04, 1.02, 1.08, 1.12],
          color: '#4F8CFF',
        },
        {
          title: 'Recent Fills',
          sub: 'EXECUTIONS',
          value: String(dashboard.fills.length),
          delta: 'Verified',
          positive: true,
          spark: [0.9, 0.98, 1.02, 1.05, 1.09, 1.15],
          color: '#2EE59D',
        },
      ]
    : [];

  return (
    <section className="page-shell" aria-labelledby="dashboard-heading">
      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
          {token && (
            <button type="button" className="btn" onClick={() => void loadDashboard()}>
              Retry
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="alert" role="status">
          <span>{notice}</span>
          <Link href="/onboarding" className="btn btn-primary" style={{ minHeight: '2.1rem' }}>
            Onboarding →
          </Link>
        </div>
      )}

      {/* Signed-Out Mobile-App Auth Sheet */}
      {!token && (
        <article className="bento-card" style={{ maxWidth: 460, margin: '1rem auto', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <span className="sidebar-logo-orb">P</span>
            <div>
              <p className="eyebrow">Plexi Terminal</p>
              <h1 id="dashboard-heading" style={{ margin: 0, fontSize: '1.35rem' }}>
                {authMode === 'login' ? 'Welcome back' : 'Create your account'}
              </h1>
            </div>
          </div>
          <p className="muted" style={{ marginBottom: '1.1rem' }}>
            Paper-first algorithmic trading with hard risk gates. Sign in to view live balances and bots.
          </p>

          <div className="pill-tabs" style={{ width: '100%', marginBottom: '1.15rem' }}>
            <button
              type="button"
              className={`pill-tab${authMode === 'login' ? ' active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setAuthMode('login')}
            >
              Sign in
            </button>
            <button
              type="button"
              className={`pill-tab${authMode === 'register' ? ' active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setAuthMode('register')}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleAuth}>
            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                required
                placeholder="you@domain.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                placeholder="Minimum 8 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            {authMode === 'login' && (
              <div className="field">
                <label htmlFor="auth-totp">2FA code (if enabled)</label>
                <input
                  id="auth-totp"
                  inputMode="numeric"
                  placeholder="6-digit code"
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                />
              </div>
            )}
            <button className="btn btn-primary" disabled={busy} type="submit" style={{ width: '100%', marginTop: '0.25rem' }}>
              {busy ? 'Please wait…' : authMode === 'login' ? 'Sign in to Terminal' : 'Create Account'}
            </button>
          </form>
        </article>
      )}

      {token && loading && (
        <div className="page-shell" role="status" aria-label="Loading dashboard">
          <div className="bento-card" style={{ display: 'grid', gap: '0.75rem' }}>
            <div className="skeleton-line" style={{ width: '32%' }} />
            <div className="skeleton-line" style={{ width: '58%', height: 34 }} />
            <div className="skeleton-line" style={{ width: '80%' }} />
          </div>
          <div className="grid">
            <div className="bento-card"><div className="skeleton-line" style={{ height: 80 }} /></div>
            <div className="bento-card"><div className="skeleton-line" style={{ height: 80 }} /></div>
          </div>
        </div>
      )}

      {token && !loading && !dashboard && (
        <div className="bento-card">
          <h2 className="card-title">Account data unavailable</h2>
          <p className="muted" style={{ margin: '0.4rem 0 1rem' }}>
            Your balances and trading activity cannot be verified right now.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void loadDashboard()}>
            Try again
          </button>
        </div>
      )}

      {dashboard && (
        <>
          {/* Hero Balance + Period Deltas (Images 1 & 2) */}
          <div className="balance-hero">
            <div>
              <p className="eyebrow">Total Balance</p>
              <h1 id="dashboard-heading" className="balance-figure" style={{ margin: '0.2rem 0 0' }}>
                {equityParts.sign}
                {equityParts.whole}
                <span className="balance-cents">{equityParts.cents}</span>
              </h1>
            </div>

            <div className="delta-strip">
              <div className="delta-item">
                <span className="muted" style={{ fontSize: '0.76rem' }}>Today</span>
                <strong
                  className="tabular"
                  style={{
                    color: dailyPnl >= 0 ? 'var(--success)' : 'var(--danger)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                  }}
                >
                  {pnlPct >= 0 ? '+' : ''}
                  {pnlPct.toFixed(2)}%
                  {dailyPnl >= 0 ? <ArrowUpRightIcon size={14} /> : <ArrowDownLeftIcon size={14} />}
                </strong>
              </div>
              <div className="delta-item">
                <span className="muted" style={{ fontSize: '0.76rem' }}>Active Bots</span>
                <strong className="tabular">{dashboard.summary.runningBots} / {dashboard.bots.length}</strong>
              </div>
              <div className="delta-item">
                <div className="button-row" style={{ marginBottom: 0 }}>
                  <Link href="/wallets" className="btn btn-primary" style={{ minHeight: '2.25rem' }}>
                    <WalletIcon size={15} />
                    <span>Wallets</span>
                  </Link>
                  <Link href="/onboarding" className="btn btn-secondary" style={{ minHeight: '2.25rem' }}>
                    <RocketIcon size={15} />
                    <span>Setup</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Card Ticker Strip (Desktop 4-Col / Mobile Horizontal Snap Carousel — Image 2) */}
          <div className="ticker-strip" aria-label="Account summary metrics">
            {tickerCards.map((t) => (
              <article key={t.title} className="ticker-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{t.title}</div>
                    <div className="muted" style={{ fontSize: '0.72rem' }}>{t.sub}</div>
                  </div>
                  <span
                    className="ticker-arrow-orb"
                    style={{
                      background: t.positive ? 'var(--success)' : 'var(--danger)',
                      color: '#060608',
                    }}
                  >
                    {t.positive ? <ArrowUpRightIcon size={15} /> : <ArrowDownLeftIcon size={15} />}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', alignItems: 'end', gap: '0.5rem' }}>
                  <div>
                    <div className="tabular" style={{ fontWeight: 700, fontSize: '1.15rem' }}>{t.value}</div>
                    <div
                      className="tabular"
                      style={{ fontSize: '0.75rem', fontWeight: 600, color: t.positive ? 'var(--success)' : 'var(--danger)' }}
                    >
                      {t.delta}
                    </div>
                  </div>
                  <MiniSparkline values={t.spark} color={t.color} height={36} />
                </div>
              </article>
            ))}
          </div>

          {/* Core Bento Row: Signature Canary-Yellow Portfolio/Bots Card + Interactive Equity Chart (Image 2) */}
          <div className="dashboard-bento-main">
            <article className="bento-card-yellow">
              <div className="card-header" style={{ marginBottom: '0.6rem' }}>
                <div>
                  <p className="eyebrow">Active Automation</p>
                  <h2 className="card-title" style={{ color: '#090a0c', fontSize: '1.12rem' }}>My Bots</h2>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ background: '#0b0c0e', color: '#ff6b4a', borderColor: 'transparent', minHeight: '2rem', padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}
                  disabled={busy || dashboard.bots.every((bot) => bot.status !== 'running')}
                  onClick={() => setConfirmStopOpen(true)}
                >
                  Stop all
                </button>
              </div>

              {dashboard.bots.length > 0 && (
                <div className="chip-row" style={{ marginBottom: '0.6rem' }}>
                  {(['all', 'running', 'paused'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      className="chip"
                      style={{
                        background: botFilter === f ? '#0b0c0e' : 'rgba(9,10,12,0.1)',
                        color: botFilter === f ? '#f4df56' : '#090a0c',
                        borderColor: 'transparent',
                        textTransform: 'capitalize',
                      }}
                      onClick={() => setBotFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}

              {dashboard.bots.length === 0 ? (
                <div style={{ padding: '1rem 0' }}>
                  <p style={{ margin: '0 0 0.85rem', fontSize: '0.88rem', color: 'rgba(9,10,12,0.78)' }}>
                    No bots configured yet. Deploy a paper strategy in seconds.
                  </p>
                  <Link href="/strategies" className="btn" style={{ background: '#0b0c0e', color: '#f4df56', borderColor: 'transparent' }}>
                    <BotIcon size={15} />
                    <span>Explore Strategies</span>
                  </Link>
                </div>
              ) : (
                <div>
                  {dashboard.bots
                    .filter((bot) => botFilter === 'all' || bot.status === botFilter)
                    .map((bot) => (
                    <div key={bot.id} className="portfolio-yellow-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                        <span className="yellow-icon-orb">{bot.strategyName.slice(0, 2).toUpperCase()}</span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#090a0c', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {bot.strategyName}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'rgba(9,10,12,0.68)' }}>
                            {bot.venue} · {bot.timeframe} · {bot.mode}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void toggleBot(bot.id, bot.status)}
                        className="btn"
                        style={{
                          minHeight: '2rem',
                          padding: '0.25rem 0.75rem',
                          fontSize: '0.74rem',
                          background: bot.status === 'running' ? '#0b0c0e' : 'rgba(9,10,12,0.12)',
                          color: bot.status === 'running' ? '#2ee59d' : '#090a0c',
                          borderColor: 'transparent',
                        }}
                      >
                        {bot.status === 'running' ? 'Running · Pause' : 'Paused · Start'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="bento-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div className="section-heading" style={{ marginBottom: '0.75rem' }}>
                <div>
                  <p className="eyebrow">Performance Chart</p>
                  <h2 className="card-title">Equity History</h2>
                </div>
                <div className="pill-tabs" role="group" aria-label="Chart timeframe">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      className={`pill-tab${timeframe === tf ? ' active' : ''}`}
                      onClick={() => setTimeframe(tf)}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
              <EquityAreaChart points={curve} accentColor="#F4DF56" />
            </article>
          </div>

          {/* Bottom Activity Bento: Open Positions + Recent Fills (2-Col Mobile Bento Cards / Desktop Tables) */}
          <div className="grid">
            <article className="bento-card">
              <div className="card-header">
                <div>
                  <p className="eyebrow">Live Book</p>
                  <h2 className="card-title">Open Positions</h2>
                </div>
                <span className="badge">{dashboard.positions.length}</span>
              </div>
              {dashboard.positions.length === 0 ? (
                <p className="muted">No open positions right now.</p>
              ) : (
                <>
                  <div className="table-wrap desktop-table-only">
                    <table>
                      <thead>
                        <tr><th>Symbol</th><th>Side</th><th>Qty</th><th>Entry</th><th>Stop</th><th>Note</th></tr>
                      </thead>
                      <tbody>
                        {dashboard.positions.map((pos) => (
                          <tr key={pos.id}>
                            <td><strong>{pos.symbol}</strong></td>
                            <td>
                              <span className={`badge ${pos.side === 'buy' || pos.side === 'long' ? 'badge-success' : 'badge-danger'}`}>
                                {pos.side}
                              </span>
                            </td>
                            <td className="tabular">{pos.quantity}</td>
                            <td className="tabular">{money(pos.entryPrice)}</td>
                            <td className="tabular">{money(pos.stopPrice)}</td>
                            <td>
                              <Link href={`/journal?positionId=${encodeURIComponent(pos.id)}`} className="link" style={{ fontSize: '0.78rem' }}>
                                Journal
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="tx-bento-grid mobile-cards-only">
                    {dashboard.positions.map((pos) => (
                      <div key={pos.id} className="tx-bento-tile">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>{pos.symbol}</strong>
                          <span className={`badge ${pos.side === 'buy' || pos.side === 'long' ? 'badge-success' : 'badge-danger'}`}>
                            {pos.side}
                          </span>
                        </div>
                        <div className="tabular" style={{ fontSize: '1.05rem', fontWeight: 700 }}>
                          {money(pos.entryPrice)}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="muted" style={{ fontSize: '0.74rem' }}>
                            Qty {pos.quantity} · SL {money(pos.stopPrice)}
                          </span>
                          <Link href={`/journal?positionId=${encodeURIComponent(pos.id)}`} className="link" style={{ fontSize: '0.74rem' }}>
                            Note →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </article>

            <article className="bento-card">
              <div className="card-header">
                <div>
                  <p className="eyebrow">Execution Tape</p>
                  <h2 className="card-title">Recent Fills</h2>
                </div>
                <Link href="/journal" className="link" style={{ fontSize: '0.8rem' }}>Journal →</Link>
              </div>
              {dashboard.fills.length === 0 ? (
                <p className="muted">No fills recorded yet.</p>
              ) : (
                <>
                  <div className="table-wrap desktop-table-only">
                    <table>
                      <thead>
                        <tr><th>Symbol</th><th>Side</th><th>Qty</th><th>Price</th></tr>
                      </thead>
                      <tbody>
                        {dashboard.fills.slice(0, 8).map((fill) => (
                          <tr key={fill.id}>
                            <td><strong>{fill.symbol}</strong></td>
                            <td>
                              <span className={`badge ${fill.side === 'buy' ? 'badge-success' : 'badge-danger'}`}>
                                {fill.side}
                              </span>
                            </td>
                            <td className="tabular">{fill.quantity}</td>
                            <td className="tabular">{money(fill.price)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="tx-bento-grid mobile-cards-only">
                    {dashboard.fills.slice(0, 8).map((fill) => (
                      <div key={fill.id} className="tx-bento-tile">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>{fill.symbol}</strong>
                          <span className={`badge ${fill.side === 'buy' ? 'badge-success' : 'badge-danger'}`}>
                            {fill.side}
                          </span>
                        </div>
                        <div className="tabular" style={{ fontSize: '1.05rem', fontWeight: 700 }}>
                          {money(fill.price)}
                        </div>
                        <div className="muted" style={{ fontSize: '0.74rem' }}>
                          Qty {fill.quantity}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </article>
          </div>
          <ConfirmSheet
            open={confirmStopOpen}
            title="Engage Emergency Stop?"
            description="This will immediately pause all running bots and block new entries until you resume them."
            confirmLabel="Stop All Bots"
            busy={busy}
            onCancel={() => setConfirmStopOpen(false)}
            onConfirm={async () => {
              await stopBots();
              setConfirmStopOpen(false);
            }}
          />
        </>
      )}
    </section>
  );
}
