'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';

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

const DEFAULT_PARAMS: Record<string, Record<string, number>> = {
  donchian: { period: 20, atrPeriod: 14, atrMultiplier: 2 },
  trend: { fast: 10, slow: 30, atrPeriod: 14, atrMultiplier: 2 },
  grid: {
    lookback: 20,
    gridStepPercent: 1.5,
    maxGridLevels: 3,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  mean_reversion: { lookback: 20, zEntry: 2, atrPeriod: 14, atrMultiplier: 2 },
  cezlsma: {
    cePeriod: 22,
    ceMultiplier: 3,
    zlsmaPeriod: 32,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  lrcutb: { lrPeriod: 11, utSensitivity: 2, atrPeriod: 10, atrMultiplier: 2 },
  bbrsi: {
    bbPeriod: 20,
    bbStdDev: 2,
    rsiPeriod: 14,
    rsiOversold: 30,
    rsiOverbought: 70,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  two_ma_aos: {
    fastMa: 20,
    slowMa: 50,
    aosPeriod: 50,
    aosSignal: 9,
    atrPeriod: 14,
    atrMultiplier: 2,
  },
  meme_momentum: {
    lookback: 12,
    volumeMultiplier: 2.5,
    atrPeriod: 10,
    atrMultiplier: 2,
  },
  meme_sniper_pullback: {
    fastEma: 8,
    slowEma: 21,
    rsiPeriod: 10,
    rsiPullbackMax: 50,
    atrPeriod: 10,
    atrMultiplier: 2,
  },
};

export default function StrategiesPage() {
  const [mode, setMode] = useState<'autopilot' | 'studio'>('autopilot');
  const [strategies, setStrategies] = useState<StrategyInfo[]>([]);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('donchian');
  const [accountId, setAccountId] = useState('');
  const [timeframe, setTimeframe] = useState('1h');
  const [paramsJson, setParamsJson] = useState(
    JSON.stringify(DEFAULT_PARAMS.donchian, null, 2),
  );
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
    setParamsJson(JSON.stringify(DEFAULT_PARAMS[slug] ?? {}, null, 2));
  }

  async function createBot(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const params = JSON.parse(paramsJson) as Record<string, unknown>;
      const res = await apiFetch<{ bot: { id: string } }>('/bots', {
        method: 'POST',
        body: JSON.stringify({
          accountId,
          strategySlug: selectedSlug,
          timeframe,
          params,
        }),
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
        return {
          time: i * 60,
          open: base,
          high: base + 1.5,
          low: base - 1.5,
          close: base + 0.3,
          volume: 10,
        };
      });
      const result = await apiFetch<BacktestResult>('/backtest', {
        method: 'POST',
        body: JSON.stringify({
          strategy: selectedSlug,
          candles,
          start: 0,
          end: 40 * 60,
        }),
      });
      setBacktest(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest unavailable');
    }
  }

  const isHighRisk =
    selectedSlug === 'grid' ||
    selectedSlug === 'mean_reversion' ||
    selectedSlug === 'bbrsi' ||
    selectedSlug === 'meme_momentum' ||
    selectedSlug === 'meme_sniper_pullback';

  return (
    <section aria-labelledby="strat-heading">
      <h1 id="strat-heading">Strategies &amp; Backtest Studio</h1>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <button
          type="button"
          className={`btn ${mode === 'autopilot' ? 'btn-primary' : ''}`}
          onClick={() => setMode('autopilot')}
        >
          Autopilot (Presets)
        </button>
        <button
          type="button"
          className={`btn ${mode === 'studio' ? 'btn-primary' : ''}`}
          onClick={() => setMode('studio')}
        >
          Studio (Custom &amp; Backtest)
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="alert" role="status">
          {message}
        </div>
      )}
      {isHighRisk && (
        <div className="alert" role="note">
          <strong>Risk Notice:</strong> Grid/DCA and Mean Reversion strategies
          carry elevated drawdown risk in strong trends. Strict risk caps are
          enforced.
        </div>
      )}

      <div className="grid">
        <div className="card">
          <h2>Launch Bot</h2>
          <form onSubmit={createBot}>
            <div className="field">
              <label htmlFor="strat-select">Strategy</label>
              <select
                id="strat-select"
                value={selectedSlug}
                onChange={(e) => onStrategyChange(e.target.value)}
              >
                {(strategies.length
                  ? strategies
                  : [
                      { id: '1', slug: 'donchian', name: 'Donchian breakout' },
                      { id: '2', slug: 'trend', name: 'EMA trend following' },
                      { id: '3', slug: 'grid', name: 'Capped grid / DCA' },
                      {
                        id: '4',
                        slug: 'mean_reversion',
                        name: 'Mean reversion',
                      },
                      {
                        id: '5',
                        slug: 'cezlsma',
                        name: 'CEZLSMA (Chandelier + ZLSMA) · Rank #1',
                      },
                      {
                        id: '6',
                        slug: 'lrcutb',
                        name: 'LRCUTB (LinReg + UT Bot) · Rank #2',
                      },
                      {
                        id: '7',
                        slug: 'bbrsi',
                        name: 'BBRSI (Bollinger + RSI) · Rank #3',
                      },
                      {
                        id: '8',
                        slug: 'two_ma_aos',
                        name: '2MAAOS (Dual MA + Andean) · Rank #4',
                      },
                      {
                        id: '9',
                        slug: 'meme_momentum',
                        name: 'Solana Meme Volume Breakout (Jupiter DEX)',
                      },
                      {
                        id: '10',
                        slug: 'meme_sniper_pullback',
                        name: 'Solana Meme Sniper Pullback (Jupiter DEX)',
                      },
                    ]
                ).map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="acc-select">Exchange Account</label>
              <select
                id="acc-select"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} ({a.mode})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="tf-select">Timeframe</label>
              <select
                id="tf-select"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
              >
                <option value="1m">1m</option>
                <option value="15m">15m</option>
                <option value="1h">1h</option>
                <option value="4h">4h</option>
              </select>
            </div>
            {mode === 'studio' && (
              <div className="field">
                <label htmlFor="params-json">Parameters (JSON)</label>
                <textarea
                  id="params-json"
                  rows={5}
                  value={paramsJson}
                  onChange={(e) => setParamsJson(e.target.value)}
                />
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary">
                Create &amp; Start Bot
              </button>
              {mode === 'studio' && (
                <button
                  type="button"
                  className="btn"
                  onClick={runBacktest}
                >
                  Run Backtest
                </button>
              )}
            </div>
          </form>
        </div>

        {mode === 'studio' && (
          <div className="card">
            <h2>Backtest Metrics</h2>
            {!backtest ? (
              <p>Run a backtest to inspect metrics and drawdown.</p>
            ) : (
              <ul>
                <li>Trades: {backtest.trades}</li>
                <li>Win rate: {(backtest.win_rate * 100).toFixed(1)}%</li>
                <li>Return: {backtest.return_pct.toFixed(2)}%</li>
                <li>Max drawdown: {(backtest.max_drawdown * 100).toFixed(2)}%</li>
                <li>Sharpe: {backtest.sharpe.toFixed(2)}</li>
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Hermes 4 Autonomous Solana Dual-Bots</h2>
          <span className="badge badge-success">NousResearch/Hermes-4-70B · Min 1.0 SOL</span>
        </div>
        <div className="grid">
          <div className="card" style={{ background: 'var(--surface-alt)' }}>
            <strong>Bot A — Hermes Martingale Bot</strong>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
              GMGN MCP + Jupiter v6 fallback · 10% base stake (2x on loss up to 40% cap) · +35% TP / -30% SL · -50% daily halt · Min 1.0 SOL.
            </div>
          </div>
          <div className="card" style={{ background: 'var(--surface-alt)' }}>
            <strong>Bot B — Hermes Sniper Bot</strong>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
              GMGN MCP + Jupiter v6 fallback · Flat 10% stake (15% cap) · +30% TP / -30% SL · -40% daily halt · Min 1.0 SOL.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
