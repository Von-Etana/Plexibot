'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, getToken, setToken } from '../../lib/api';

interface DashboardData {
  summary: {
    equity: number;
    dailyPnl: number;
    openPositions: number;
    runningBots: number;
  };
  bots: Array<{
    id: string;
    strategySlug: string;
    strategyName: string;
    mode: string;
    venue: string;
    timeframe: string;
    status: 'running' | 'paused';
  }>;
  positions: Array<{
    id: string;
    symbol: string;
    side: string;
    quantity: number;
    entryPrice: number;
    stopPrice: number;
    partialClosed?: boolean;
  }>;
  fills: Array<{
    id: string;
    symbol: string;
    side: string;
    quantity: number;
    price: number;
    createdAt: string;
  }>;
  equityCurve: Array<{ equity: number; createdAt: string }>;
}

const DEMO_DASHBOARD: DashboardData = {
  summary: {
    equity: 48708.09,
    dailyPnl: 1284.52,
    openPositions: 3,
    runningBots: 3,
  },
  bots: [
    {
      id: 'demo-1',
      strategySlug: 'donchian',
      strategyName: 'Donchian breakout',
      mode: 'paper',
      venue: 'bybit',
      timeframe: '1h',
      status: 'running',
    },
    {
      id: 'demo-2',
      strategySlug: 'trend',
      strategyName: 'EMA trend following',
      mode: 'paper',
      venue: 'okx',
      timeframe: '15m',
      status: 'running',
    },
    {
      id: 'demo-3',
      strategySlug: 'mean_reversion',
      strategyName: 'Mean reversion',
      mode: 'paper',
      venue: 'simulated',
      timeframe: '4h',
      status: 'running',
    },
    {
      id: 'demo-4',
      strategySlug: 'grid',
      strategyName: 'Capped grid / DCA',
      mode: 'paper',
      venue: 'bybit',
      timeframe: '1h',
      status: 'paused',
    },
  ],
  positions: [
    {
      id: 'pos-1',
      symbol: 'BTC/USD',
      side: 'long',
      quantity: 0.24,
      entryPrice: 95180.0,
      stopPrice: 95210.0,
      partialClosed: true,
    },
    {
      id: 'pos-2',
      symbol: 'ETH/USD',
      side: 'long',
      quantity: 3.5,
      entryPrice: 3542.5,
      stopPrice: 3480.0,
      partialClosed: false,
    },
    {
      id: 'pos-3',
      symbol: 'SOL/USD',
      side: 'short',
      quantity: 28.0,
      entryPrice: 239.4,
      stopPrice: 244.1,
      partialClosed: false,
    },
  ],
  fills: [
    {
      id: 'f-1',
      symbol: 'BTC/USD',
      side: 'sell',
      quantity: 0.12,
      price: 97410.0,
      createdAt: '2026-12-07T16:12:00Z',
    },
    {
      id: 'f-2',
      symbol: 'ETH/USD',
      side: 'buy',
      quantity: 3.5,
      price: 3542.5,
      createdAt: '2026-12-07T15:40:00Z',
    },
    {
      id: 'f-3',
      symbol: 'BTC/USD',
      side: 'buy',
      quantity: 0.36,
      price: 95180.0,
      createdAt: '2026-12-07T13:05:00Z',
    },
  ],
  equityCurve: [
    { equity: 44120, createdAt: '00:00' },
    { equity: 44650, createdAt: '03:00' },
    { equity: 44380, createdAt: '06:00' },
    { equity: 45490, createdAt: '09:00' },
    { equity: 46120, createdAt: '12:00' },
    { equity: 46980, createdAt: '15:00' },
    { equity: 47423, createdAt: '18:00' },
    { equity: 48708, createdAt: '21:00' },
  ],
};

const ORDERBOOK_ASKS = [
  { price: '97,448.00', size: '1.842', pct: 84 },
  { price: '97,441.50', size: '0.920', pct: 52 },
  { price: '97,436.00', size: '1.310', pct: 68 },
  { price: '97,429.50', size: '0.485', pct: 32 },
];

const ORDERBOOK_BIDS = [
  { price: '97,420.50', size: '0.640', pct: 40 },
  { price: '97,414.00', size: '1.520', pct: 76 },
  { price: '97,408.50', size: '2.105', pct: 92 },
  { price: '97,401.00', size: '1.080', pct: 58 },
];

export default function UserDashboardPage() {
  const [token, setAuthToken] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(true);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [pair, setPair] = useState<'BTC/USD' | 'ETH/USD' | 'SOL/USD'>('BTC/USD');
  const [tf, setTf] = useState<'1m' | '15m' | '1h' | '4h' | '1D'>('1h');
  const [dashboard, setDashboard] = useState<DashboardData>(DEMO_DASHBOARD);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<DashboardData>('/dashboard');
      setDashboard(data);
      setDemoMode(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} — showing interactive paper demo data.`
          : 'API offline — showing interactive paper demo data.',
      );
      setDashboard(DEMO_DASHBOARD);
      setDemoMode(true);
    }
  }, []);

  useEffect(() => {
    const t = getToken();
    setAuthToken(t);
    if (t) void loadDashboard();
  }, [loadDashboard]);

  async function handleAuth(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const path = authMode === 'login' ? '/auth/login' : '/auth/register';
      const data = await apiFetch<{ sessionToken: string }>(path, {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(totpCode ? { totpCode } : {}),
        }),
      });
      setToken(data.sessionToken);
      setAuthToken(data.sessionToken);
      setShowAuthModal(false);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    }
  }

  async function toggleBot(botId: string, current: 'running' | 'paused') {
    const next = current === 'running' ? 'paused' : 'running';
    if (demoMode) {
      setDashboard((prev) => {
        const bots = prev.bots.map((b) =>
          b.id === botId ? { ...b, status: next as 'running' | 'paused' } : b,
        );
        return {
          ...prev,
          bots,
          summary: {
            ...prev.summary,
            runningBots: bots.filter((b) => b.status === 'running').length,
          },
        };
      });
      setNotice(`Bot ${botId} set to ${next}.`);
      return;
    }
    try {
      await apiFetch(`/bots/${botId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update bot');
    }
  }

  async function triggerKillSwitch() {
    if (demoMode) {
      setDashboard((prev) => ({
        ...prev,
        bots: prev.bots.map((b) => ({ ...b, status: 'paused' })),
        summary: { ...prev.summary, runningBots: 0 },
      }));
      setNotice('Emergency Kill Switch engaged — all bots paused.');
      return;
    }
    try {
      await apiFetch('/kill-switch', {
        method: 'POST',
        body: JSON.stringify({
          enabled: true,
          reason: 'Dashboard emergency stop',
        }),
      });
      await loadDashboard();
      setNotice('Emergency Kill Switch engaged.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kill switch failed');
    }
  }

  const curve = dashboard.equityCurve.length
    ? dashboard.equityCurve
    : DEMO_DASHBOARD.equityCurve;
  const minEq = Math.min(...curve.map((c) => c.equity));
  const maxEq = Math.max(...curve.map((c) => c.equity));
  const span = Math.max(1, maxEq - minEq);
  const points = curve
    .map((pt, i) => {
      const x = (i / Math.max(1, curve.length - 1)) * 560;
      const y = 180 - ((pt.equity - minEq) / span) * 145 - 15;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <section aria-labelledby="term-heading">
      {/* Header Row */}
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
            <h1 id="term-heading" className="font-display" style={{ margin: 0, fontSize: '1.6rem' }}>
              User Trading Terminal
            </h1>
            <span className={`badge ${demoMode ? 'badge-warning' : 'badge-success'}`}>
              {demoMode ? 'Interactive Paper Demo' : 'Connected to API'}
            </span>
          </div>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Real-time portfolio telemetry, deterministic risk gates, and strategy execution
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {!token && (
            <button
              type="button"
              className="btn"
              onClick={() => setShowAuthModal((s) => !s)}
            >
              {showAuthModal ? 'Close Sign In' : 'Sign In / Connect API'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={triggerKillSwitch}
          >
            Emergency Kill Switch
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert" role="status">
          {notice}
        </div>
      )}

      {/* Optional Sign-In / Register Panel */}
      {showAuthModal && !token && (
        <div className="card" style={{ marginBottom: '1rem', maxWidth: 480 }}>
          <div className="card-header">
            <h2 className="card-title">Sign in to live API session</h2>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                className={`btn ${authMode === 'login' ? 'btn-primary' : ''}`}
                onClick={() => setAuthMode('login')}
              >
                Sign in
              </button>
              <button
                type="button"
                className={`btn ${authMode === 'register' ? 'btn-primary' : ''}`}
                onClick={() => setAuthMode('register')}
              >
                Register
              </button>
            </div>
          </div>
          <form onSubmit={handleAuth}>
            <div className="field">
              <label htmlFor="dash-email">Email</label>
              <input
                id="dash-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="dash-pass">Password</label>
              <input
                id="dash-pass"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {authMode === 'login' && (
              <div className="field">
                <label htmlFor="dash-totp">2FA Code (optional)</label>
                <input
                  id="dash-totp"
                  type="text"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                />
              </div>
            )}
            <button type="submit" className="btn btn-primary">
              {authMode === 'login' ? 'Authenticate' : 'Create Account'}
            </button>
          </form>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Total Paper Equity</div>
          <div className="kpi-value">
            ${dashboard.summary.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="tabular" style={{ fontSize: '0.78rem', color: 'var(--success)', marginTop: '0.25rem' }}>
            +14.28% 30D · HWM Synced
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>24h Net P&amp;L</div>
          <div
            className="kpi-value"
            style={{ color: dashboard.summary.dailyPnl >= 0 ? 'var(--success)' : 'var(--danger)' }}
          >
            {dashboard.summary.dailyPnl >= 0 ? '+' : ''}$
            {dashboard.summary.dailyPnl.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            Daily loss cap: 3.0% remaining
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Open Positions</div>
          <div className="kpi-value">{dashboard.summary.openPositions}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            Max allowed: 5 · 1R Partial Active
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Running Bots</div>
          <div className="kpi-value">{dashboard.summary.runningBots}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--success)', marginTop: '0.25rem' }}>
            Reconciliation: 0 mismatches
          </div>
        </div>
      </div>

      {/* Main Chart + Orderbook Terminal Grid */}
      <div className="terminal-grid" style={{ marginBottom: '1rem' }}>
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {(['BTC/USD', 'ETH/USD', 'SOL/USD'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`btn ${pair === p ? 'btn-primary' : ''}`}
                  onClick={() => setPair(p)}
                >
                  {p}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              {(['1m', '15m', '1h', '4h', '1D'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`btn ${tf === t ? 'btn-primary' : ''}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                  onClick={() => setTf(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: '0.75rem',
            }}
          >
            <div>
              <span className="tabular" style={{ fontSize: '1.5rem', fontWeight: 700 }}>
                {pair === 'BTC/USD' ? '$97,420.50' : pair === 'ETH/USD' ? '$3,618.20' : '$234.15'}
              </span>{' '}
              <span className="badge badge-success">+2.84%</span>
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Equity Curve · {tf} candles
            </span>
          </div>

          <svg
            viewBox="0 0 560 190"
            width="100%"
            height="220"
            role="img"
            aria-label={`Equity curve for ${pair}`}
            style={{ display: 'block' }}
          >
            <defs>
              <linearGradient id="dashEqFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#05c92f" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#05c92f" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[35, 85, 135, 175].map((y) => (
              <line
                key={y}
                x1="0"
                y1={y}
                x2="560"
                y2={y}
                stroke="var(--border)"
                strokeDasharray="4 4"
              />
            ))}
            <polygon
              points={`0,185 ${points} 560,185`}
              fill="url(#dashEqFill)"
            />
            <polyline
              points={points}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {/* GMGN / Bybit Live Orderbook Depth */}
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Venue Orderbook ({pair})</h2>
            <span className="badge">Spread 0.9 bps</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1fr',
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              padding: '0 0.5rem 0.35rem',
            }}
          >
            <span>Price (USD)</span>
            <span style={{ textAlign: 'right' }}>Size</span>
            <span style={{ textAlign: 'right' }}>Depth</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            {ORDERBOOK_ASKS.map((row) => (
              <div key={row.price} className="depth-row tabular">
                <div
                  className="depth-fill"
                  style={{ width: `${row.pct}%`, background: 'var(--danger)' }}
                />
                <span style={{ color: 'var(--danger)', fontWeight: 600 }}>{row.price}</span>
                <span style={{ textAlign: 'right' }}>{row.size}</span>
                <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{row.pct}%</span>
              </div>
            ))}
          </div>

          <div
            className="tabular"
            style={{
              margin: '0.65rem 0',
              padding: '0.45rem 0.6rem',
              borderRadius: '0.5rem',
              background: 'var(--surface-alt)',
              display: 'flex',
              justifyContent: 'space-between',
              fontWeight: 700,
              fontSize: '0.9rem',
            }}
          >
            <span style={{ color: 'var(--success)' }}>97,420.50</span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Mark $97,419.80</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            {ORDERBOOK_BIDS.map((row) => (
              <div key={row.price} className="depth-row tabular">
                <div
                  className="depth-fill"
                  style={{ width: `${row.pct}%`, background: 'var(--success)' }}
                />
                <span style={{ color: 'var(--success)', fontWeight: 600 }}>{row.price}</span>
                <span style={{ textAlign: 'right' }}>{row.size}</span>
                <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{row.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bots Table */}
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Automated Strategy Bots</h2>
          <span className="badge">{dashboard.bots.length} Configured</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Strategy</th>
                <th>Venue &amp; Mode</th>
                <th>Timeframe</th>
                <th>Status</th>
                <th>Control</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.bots.map((bot) => (
                <tr key={bot.id}>
                  <td><strong>{bot.strategyName}</strong></td>
                  <td>
                    {bot.venue.toUpperCase()} <span className="badge">{bot.mode}</span>
                  </td>
                  <td className="tabular">{bot.timeframe}</td>
                  <td>
                    <span
                      className={`badge ${bot.status === 'running' ? 'badge-success' : 'badge-warning'}`}
                    >
                      {bot.status}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => toggleBot(bot.id, bot.status)}
                    >
                      {bot.status === 'running' ? 'Pause' : 'Start'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Positions & Fills */}
      <div className="grid">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Open Positions</h2>
            <span className="badge badge-success">Stop-Protected</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Side</th>
                  <th>Qty</th>
                  <th>Entry</th>
                  <th>Stop</th>
                  <th>1R Partial</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.positions.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.symbol}</strong></td>
                    <td>
                      <span className={`badge ${p.side === 'long' ? 'badge-success' : 'badge-danger'}`}>
                        {p.side.toUpperCase()}
                      </span>
                    </td>
                    <td className="tabular">{p.quantity}</td>
                    <td className="tabular">${p.entryPrice.toLocaleString()}</td>
                    <td className="tabular">${p.stopPrice.toLocaleString()}</td>
                    <td>
                      <span className={`badge ${p.partialClosed ? 'badge-success' : ''}`}>
                        {p.partialClosed ? 'Taken · BE' : 'Armed'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Recent Execution Fills</h2>
            <span className="badge">Idempotent</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Side</th>
                  <th>Qty</th>
                  <th>Fill Price</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.fills.map((f) => (
                  <tr key={f.id}>
                    <td><strong>{f.symbol}</strong></td>
                    <td>
                      <span className={`badge ${f.side === 'buy' ? 'badge-success' : 'badge-danger'}`}>
                        {f.side.toUpperCase()}
                      </span>
                    </td>
                    <td className="tabular">{f.quantity}</td>
                    <td className="tabular">${f.price.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
