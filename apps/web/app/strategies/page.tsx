'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';
import { RiskArcGauge } from '../../components/ui/Charts';
import { BotIcon, ChartIcon } from '../../components/ui/Icons';

interface StrategyInfo {
  id: string;
  slug: string;
  name: string;
}

interface AccountInfo {
  id: string;
  label: string;
  mode: string;
  venue: string;
}

interface BacktestResult {
  trades: number;
  win_rate: number;
  return_pct: number;
  max_drawdown: number;
  sharpe: number;
}

type Category = 'all' | 'crypto' | 'forex' | 'solana';

const STRATEGY_META: Record<
  string,
  { category: Exclude<Category, 'all'>; risk: 'Low' | 'Medium' | 'High'; badge?: string; desc: string }
> = {
  donchian: { category: 'crypto', risk: 'Low', desc: 'Classic channel breakout with ATR stops' },
  trend: { category: 'crypto', risk: 'Low', desc: 'Fast/slow EMA trend-following crossover' },
  grid: { category: 'crypto', risk: 'High', desc: 'Capped DCA grid with hard exposure guard' },
  mean_reversion: { category: 'crypto', risk: 'High', desc: 'Z-score mean reversion with ATR stops' },
  cezlsma: { category: 'forex', risk: 'Medium', badge: 'Rank #1', desc: 'Chandelier Exit + Zero-Lag LSMA trend' },
  lrcutb: { category: 'forex', risk: 'Medium', badge: 'Rank #2', desc: 'Linear Regression + UT Bot ATR trail' },
  bbrsi: { category: 'forex', risk: 'High', badge: 'Rank #3', desc: 'Bollinger Band + RSI reversal filter' },
  two_ma_aos: { category: 'forex', risk: 'Medium', badge: 'Rank #4', desc: 'Dual MA + Andean Oscillator momentum' },
  meme_momentum: { category: 'solana', risk: 'High', badge: 'Jupiter', desc: 'Volume spike breakout with rug-check gate' },
  meme_sniper_pullback: { category: 'solana', risk: 'High', badge: 'Jupiter', desc: 'Uptrend RSI dip recovery on Solana DEX' },
};

const FALLBACK_STRATEGIES: StrategyInfo[] = [
  { id: '1', slug: 'donchian', name: 'Donchian Breakout' },
  { id: '2', slug: 'trend', name: 'EMA Trend Following' },
  { id: '3', slug: 'grid', name: 'Capped Grid / DCA' },
  { id: '4', slug: 'mean_reversion', name: 'Mean Reversion' },
  { id: '5', slug: 'cezlsma', name: 'CEZLSMA (Chandelier + ZLSMA)' },
  { id: '6', slug: 'lrcutb', name: 'LRCUTB (LinReg + UT Bot)' },
  { id: '7', slug: 'bbrsi', name: 'BBRSI (Bollinger + RSI)' },
  { id: '8', slug: 'two_ma_aos', name: '2MAAOS (Dual MA + Andean)' },
  { id: '9', slug: 'meme_momentum', name: 'Solana Meme Breakout' },
  { id: '10', slug: 'meme_sniper_pullback', name: 'Solana Meme Sniper Pullback' },
];

const DEFAULT_PARAMS: Record<string, Record<string, number>> = {
  donchian: { period: 20, atrPeriod: 14, atrMultiplier: 2 },
  trend: { fast: 10, slow: 30, atrPeriod: 14, atrMultiplier: 2 },
  grid: { lookback: 20, gridStepPercent: 1.5, maxGridLevels: 3, atrPeriod: 14, atrMultiplier: 2 },
  mean_reversion: { lookback: 20, zEntry: 2, atrPeriod: 14, atrMultiplier: 2 },
  cezlsma: { cePeriod: 22, ceMultiplier: 3, zlsmaPeriod: 32, atrPeriod: 14, atrMultiplier: 2 },
  lrcutb: { lrPeriod: 11, utSensitivity: 2, atrPeriod: 10, atrMultiplier: 2 },
  bbrsi: { bbPeriod: 20, bbStdDev: 2, rsiPeriod: 14, rsiOversold: 30, rsiOverbought: 70, atrPeriod: 14, atrMultiplier: 2 },
  two_ma_aos: { fastMa: 20, slowMa: 50, aosPeriod: 50, aosSignal: 9, atrPeriod: 14, atrMultiplier: 2 },
  meme_momentum: { lookback: 12, volumeMultiplier: 2.5, atrPeriod: 10, atrMultiplier: 2 },
  meme_sniper_pullback: { fastEma: 8, slowEma: 21, rsiPeriod: 10, rsiPullbackMax: 50, atrPeriod: 10, atrMultiplier: 2 },
};

function humanizeParam(key: string) {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

export default function StrategiesPage() {
  const [copyWallet, setCopyWallet] = useState('');
  const [copyAmount, setCopyAmount] = useState('25');
  const [copyDaily, setCopyDaily] = useState('100');
  const [copyMessage, setCopyMessage] = useState('');
  const [mode, setMode] = useState<'autopilot' | 'studio' | 'copy'>('autopilot');
  const [category, setCategory] = useState<Category>('all');
  const [strategies, setStrategies] = useState<StrategyInfo[]>([]);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('donchian');
  const [accountId, setAccountId] = useState('');
  const [timeframe, setTimeframe] = useState('1h');
  const [paramValues, setParamValues] = useState<Record<string, number>>(DEFAULT_PARAMS.donchian);
  const [paramsJson, setParamsJson] = useState(JSON.stringify(DEFAULT_PARAMS.donchian, null, 2));
  const [showRawJson, setShowRawJson] = useState(false);
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const incomingWallet = new URLSearchParams(window.location.search).get('copyWallet') ?? '';
    if (incomingWallet) {
      setCopyWallet(incomingWallet);
      setMode('copy');
    }
    void (async () => {
      try {
        const [sRes, aRes] = await Promise.all([
          apiFetch<{ strategies: StrategyInfo[] }>('/strategies'),
          apiFetch<{ accounts: AccountInfo[] }>('/accounts'),
        ]);
        setStrategies(sRes.strategies);
        setAccounts(aRes.accounts);
        if (aRes.accounts[0]) setAccountId(aRes.accounts[0].id);
      } catch {
        // Unauthenticated
      }
    })();
  }, []);

  function onStrategyChange(slug: string) {
    setSelectedSlug(slug);
    const next = { ...(DEFAULT_PARAMS[slug] ?? {}) };
    setParamValues(next);
    setParamsJson(JSON.stringify(next, null, 2));
    setBacktest(null);
  }

  function updateParam(key: string, val: number) {
    const next = { ...paramValues, [key]: val };
    setParamValues(next);
    setParamsJson(JSON.stringify(next, null, 2));
  }

  async function createBot(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const params = showRawJson ? (JSON.parse(paramsJson) as Record<string, unknown>) : paramValues;
      const res = await apiFetch<{ bot: { id: string } }>('/bots', {
        method: 'POST',
        body: JSON.stringify({ accountId, strategySlug: selectedSlug, timeframe, params }),
      });
      await apiFetch(`/bots/${res.bot.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'running' }),
      });
      setMessage('Bot created and started.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bot');
    }
  }

  async function runBacktest() {
    setError(null);
    try {
      const candles = Array.from({ length: 40 }, (_, i) => {
        const base = 100 + Math.sin(i / 4) * 5 + i * 0.4;
        return { time: i * 60, open: base, high: base + 1.5, low: base - 1.5, close: base + 0.3, volume: 10 };
      });
      const result = await apiFetch<BacktestResult>('/backtest', {
        method: 'POST',
        body: JSON.stringify({ strategy: selectedSlug, candles, start: 0, end: 40 * 60 }),
      });
      setBacktest(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest unavailable');
    }
  }

  async function createCopyTrade(e: FormEvent) {
    e.preventDefault();
    setCopyMessage('');
    setError(null);
    if (!copyWallet || !accountId) {
      return setCopyMessage('Select a wallet account and enter a followed wallet.');
    }
    try {
      await apiFetch('/solana/copy-trades', {
        method: 'POST',
        body: JSON.stringify({
          accountId,
          followedWallet: copyWallet,
          status: 'paused',
          sizingMode: 'fixed',
          sizingValue: Number(copyAmount),
          maxPerTrade: Number(copyAmount),
          maxDaily: Number(copyDaily),
          maxSlippageBps: 150,
          allowedMints: [],
          blockedMints: [],
        }),
      });
      setCopyMessage('Copy trade saved paused. Review it in your wallet before enabling.');
    } catch (err) {
      setCopyMessage(err instanceof Error ? err.message : 'Unable to save copy trade');
    }
  }

  const catalog = strategies.length ? strategies : FALLBACK_STRATEGIES;
  const visibleCatalog = catalog.filter(
    (s) => category === 'all' || (STRATEGY_META[s.slug]?.category ?? 'crypto') === category,
  );
  const selectedMeta = STRATEGY_META[selectedSlug];
  const isHighRisk = selectedMeta?.risk === 'High';

  return (
    <section className="page-shell" aria-labelledby="strat-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Automation Studio</p>
          <h1 id="strat-heading">Strategies &amp; Backtest Studio</h1>
          <p className="muted">Pick a battle-tested strategy, tune parameters with visual controls, and validate before launch.</p>
        </div>
        <div className="pill-tabs" role="tablist" aria-label="Strategy workspace mode">
          <button type="button" role="tab" aria-selected={mode === 'autopilot'} className={`pill-tab${mode === 'autopilot' ? ' active' : ''}`} onClick={() => setMode('autopilot')}>
            Autopilot
          </button>
          <button type="button" role="tab" aria-selected={mode === 'studio'} className={`pill-tab${mode === 'studio' ? ' active' : ''}`} onClick={() => setMode('studio')}>
            Studio &amp; Backtest
          </button>
          <button type="button" role="tab" aria-selected={mode === 'copy'} className={`pill-tab${mode === 'copy' ? ' active' : ''}`} onClick={() => setMode('copy')}>
            Copy Wallet
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert"><span>{error}</span></div>}
      {message && <div className="alert" role="status"><span>{message}</span></div>}
      {isHighRisk && mode !== 'copy' && (
        <div className="notice" role="note">
          <span><strong>Elevated Volatility Notice:</strong> Strict stop-loss and daily loss gates are enforced automatically.</span>
        </div>
      )}

      {mode === 'copy' ? (
        <div className="bento-card" style={{ maxWidth: 620 }}>
          <h2 className="card-title" style={{ marginBottom: '0.35rem' }}>Copy a Solana Wallet Safely</h2>
          <p className="muted" style={{ marginBottom: '1rem' }}>
            Every copy-trade configuration starts paused until you explicitly resume it.
          </p>
          {copyMessage && <div className="alert" role="status"><span>{copyMessage}</span></div>}
          <form onSubmit={createCopyTrade}>
            <div className="field">
              <label htmlFor="copy-account">Execution Account</label>
              <select id="copy-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.length === 0 ? <option value="">Sign in to load accounts</option> : accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.label} ({a.mode})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="copy-wallet">Followed Wallet Address</label>
              <input id="copy-wallet" value={copyWallet} placeholder="Solana Base58 address" onChange={(e) => setCopyWallet(e.target.value)} />
            </div>
            <div className="grid">
              <div className="field">
                <label htmlFor="copy-amount">Max Per Trade (USD)</label>
                <input id="copy-amount" type="number" min="1" value={copyAmount} onChange={(e) => setCopyAmount(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="copy-daily">Max Daily Cap (USD)</label>
                <input id="copy-daily" type="number" min="1" value={copyDaily} onChange={(e) => setCopyDaily(e.target.value)} />
              </div>
            </div>
            <button className="btn btn-primary" type="submit" style={{ width: '100%' }}>
              Save Paused Copy Setup
            </button>
          </form>
        </div>
      ) : (
        <>
          {/* Visual Strategy Marketplace Picker */}
          <div className="bento-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Step 1 · Select Strategy</p>
                <h2 className="card-title">Strategy Catalog ({visibleCatalog.length})</h2>
              </div>
              <div className="chip-row" role="group" aria-label="Filter strategies by market">
                {([
                  ['all', 'All'],
                  ['crypto', 'Crypto'],
                  ['forex', 'Forex Top 4'],
                  ['solana', 'Solana Meme'],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`chip${category === val ? ' active' : ''}`}
                    onClick={() => setCategory(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="select-card-grid">
              {visibleCatalog.map((s) => {
                const meta = STRATEGY_META[s.slug];
                const selected = selectedSlug === s.slug;
                return (
                  <button
                    key={s.slug}
                    type="button"
                    className={`select-card${selected ? ' selected' : ''}`}
                    onClick={() => onStrategyChange(s.slug)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                      <strong style={{ fontSize: '0.88rem' }}>{s.name}</strong>
                      {meta?.badge && <span className="badge badge-warning">{meta.badge}</span>}
                    </div>
                    <span className="muted" style={{ fontSize: '0.76rem' }}>{meta?.desc ?? 'Automated risk-gated strategy'}</span>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                      <span className={`badge ${meta?.risk === 'Low' ? 'badge-success' : meta?.risk === 'High' ? 'badge-danger' : ''}`}>
                        {meta?.risk ?? 'Medium'} Risk
                      </span>
                      {selected && <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--accent)' }}>Selected ✓</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Launch & Studio Grid */}
          <div className="grid">
            <form onSubmit={createBot} className="bento-card">
              <div className="card-header">
                <div>
                  <p className="eyebrow">Step 2 · Configure &amp; Launch</p>
                  <h2 className="card-title">Deploy Bot</h2>
                </div>
                <BotIcon size={20} style={{ color: 'var(--accent)' }} />
              </div>

              <div className="field">
                <label htmlFor="acc-select">Execution Account</label>
                <select id="acc-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {accounts.length === 0 ? (
                    <option value="">Sign in to load accounts</option>
                  ) : (
                    accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.label} ({a.mode})</option>
                    ))
                  )}
                </select>
              </div>

              <div className="field">
                <label>Timeframe</label>
                <div className="chip-row">
                  {['5m', '15m', '1h', '4h', '1d'].map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      className={`chip${timeframe === tf ? ' active' : ''}`}
                      onClick={() => setTimeframe(tf)}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'studio' && (
                <div style={{ marginTop: '0.85rem' }}>
                  <div className="section-heading" style={{ marginBottom: '0.5rem' }}>
                    <span className="eyebrow">Parameters</span>
                    <button type="button" className="chip" onClick={() => setShowRawJson((v) => !v)}>
                      {showRawJson ? 'Use Visual Inputs' : 'Advanced JSON'}
                    </button>
                  </div>
                  {showRawJson ? (
                    <div className="field">
                      <label htmlFor="params-json">Raw JSON</label>
                      <textarea id="params-json" rows={5} value={paramsJson} onChange={(e) => setParamsJson(e.target.value)} />
                    </div>
                  ) : (
                    <div className="tx-bento-grid" style={{ marginBottom: '0.9rem' }}>
                      {Object.entries(paramValues).map(([k, v]) => (
                        <div key={k} className="field" style={{ marginBottom: 0 }}>
                          <label htmlFor={`param-${k}`}>{humanizeParam(k)}</label>
                          <input
                            id={`param-${k}`}
                            type="number"
                            step="any"
                            value={v}
                            onChange={(e) => updateParam(k, Number(e.target.value))}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '0.5rem' }}>
                Launch &amp; Start Bot
              </button>
            </form>

            {/* Visual Backtest Scorecard */}
            <div className="bento-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '1rem' }}>
              <div>
                <div className="card-header">
                  <div>
                    <p className="eyebrow">Step 3 · Research Validation</p>
                    <h2 className="card-title">Backtest Scorecard</h2>
                  </div>
                  <ChartIcon size={20} style={{ color: 'var(--accent)' }} />
                </div>
                <p className="muted" style={{ marginBottom: '1rem' }}>
                  Simulate <strong>{selectedSlug}</strong> via the Python research engine with fees and slippage before deploying.
                </p>

                {backtest ? (
                  <div style={{ display: 'grid', gap: '0.85rem' }}>
                    <div className="risk-gauge-card">
                      <div>
                        <p className="eyebrow">Win Rate</p>
                        <div className="tabular" style={{ fontSize: '1.85rem', fontWeight: 700 }}>
                          {(backtest.win_rate * 100).toFixed(1)}%
                        </div>
                        <span className="muted" style={{ fontSize: '0.76rem' }}>{backtest.trades} simulated trades</span>
                      </div>
                      <RiskArcGauge percent={backtest.win_rate * 100} color="#2EE59D" label="Win rate" />
                    </div>

                    <div className="tx-bento-grid">
                      <div className="tx-bento-tile">
                        <span className="muted" style={{ fontSize: '0.74rem' }}>Return</span>
                        <strong className="tabular" style={{ fontSize: '1.15rem', color: backtest.return_pct >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                          {backtest.return_pct >= 0 ? '+' : ''}{backtest.return_pct.toFixed(2)}%
                        </strong>
                      </div>
                      <div className="tx-bento-tile">
                        <span className="muted" style={{ fontSize: '0.74rem' }}>Max Drawdown</span>
                        <strong className="tabular" style={{ fontSize: '1.15rem', color: 'var(--danger)' }}>
                          {backtest.max_drawdown.toFixed(2)}%
                        </strong>
                      </div>
                      <div className="tx-bento-tile">
                        <span className="muted" style={{ fontSize: '0.74rem' }}>Sharpe Ratio</span>
                        <strong className="tabular" style={{ fontSize: '1.15rem', color: 'var(--accent)' }}>
                          {backtest.sharpe.toFixed(2)}
                        </strong>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="empty-chart">
                    <p className="muted" style={{ margin: 0 }}>Run a quick backtest to preview Win Rate, Drawdown, and Sharpe.</p>
                  </div>
                )}
              </div>

              <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={() => void runBacktest()}>
                Run Backtest on {selectedSlug}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
