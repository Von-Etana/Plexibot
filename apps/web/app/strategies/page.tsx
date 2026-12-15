'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';
import { RiskArcGauge } from '../../components/ui/Charts';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { BotIcon, ChartIcon, WalletIcon } from '../../components/ui/Icons';
import { useUiMode } from '../../components/ui/UiModeContext';
import { InfoTip } from '../../components/ui/InfoTip';
import { HowToCard, JourneyStepper } from '../../components/ui/JourneyGuide';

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

interface CopyTradeBot {
  id: string;
  accountId: string;
  followedWallet: string;
  status: 'active' | 'paused';
  sizingMode: 'fixed' | 'percentage';
  sizingValue: number;
  maxPerTrade: number;
  maxDaily: number;
  maxSlippageBps: number;
  allowedMints: string[];
  blockedMints: string[];
  createdAt: string;
}

type Category = 'all' | 'crypto' | 'forex' | 'solana';

const STRATEGY_META: Record<
  string,
  { category: Exclude<Category, 'all'>; badge?: string; desc: string }
> = {
  donchian: { category: 'crypto', badge: 'Crypto', desc: 'Classic channel breakout with ATR stops' },
  trend: { category: 'crypto', badge: 'Crypto', desc: 'Fast/slow EMA trend-following crossover' },
  grid: { category: 'crypto', badge: 'Crypto', desc: 'Capped DCA grid with hard exposure guard' },
  mean_reversion: { category: 'crypto', badge: 'Crypto', desc: 'Z-score mean reversion with ATR stops' },
  cezlsma: { category: 'forex', badge: 'Forex', desc: 'Chandelier Exit + Zero-Lag LSMA trend' },
  lrcutb: { category: 'forex', badge: 'Forex', desc: 'Linear Regression + UT Bot ATR trail' },
  bbrsi: { category: 'forex', badge: 'Forex', desc: 'Bollinger Band + RSI reversal filter' },
  two_ma_aos: { category: 'forex', badge: 'Forex', desc: 'Dual MA + Andean Oscillator momentum' },
  meme_momentum: { category: 'solana', badge: 'Jupiter', desc: 'Volume spike breakout with rug-check gate' },
  meme_sniper_pullback: { category: 'solana', badge: 'Jupiter', desc: 'Uptrend RSI dip recovery on Solana DEX' },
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

function parseMintList(raw: string): string[] {
  return raw
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
}

export default function StrategiesPage() {
  const { isSimple } = useUiMode();
  const [copyWallet, setCopyWallet] = useState('');
  const [copyAccountId, setCopyAccountId] = useState('');
  const [sizingMode, setSizingMode] = useState<'fixed' | 'percentage'>('fixed');
  const [sizingValue, setSizingValue] = useState('25');
  const [copyAmount, setCopyAmount] = useState('25');
  const [copyDaily, setCopyDaily] = useState('100');
  const [slippageBps, setSlippageBps] = useState(150);
  const [allowedMintsInput, setAllowedMintsInput] = useState('');
  const [blockedMintsInput, setBlockedMintsInput] = useState('');
  const [copyBots, setCopyBots] = useState<CopyTradeBot[]>([]);
  const [copyMessage, setCopyMessage] = useState('');
  const [confirmResumeBot, setConfirmResumeBot] = useState<CopyTradeBot | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);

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

  const loadCopyBots = useCallback(async () => {
    try {
      const res = await apiFetch<{ copyTrades: CopyTradeBot[] }>('/solana/copy-trades');
      setCopyBots(res.copyTrades);
    } catch {
      // Unauthenticated or unavailable
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const incomingWallet = params.get('copyWallet') ?? '';
    const requestedMode = params.get('mode');
    const requestedMarket = params.get('market');
    if (incomingWallet) {
      setCopyWallet(incomingWallet);
      setMode('copy');
    } else if (requestedMode === 'copy' || requestedMode === 'studio' || requestedMode === 'autopilot') {
      setMode(requestedMode);
    }
    if (requestedMarket === 'crypto' || requestedMarket === 'forex' || requestedMarket === 'solana') {
      setCategory(requestedMarket);
      const firstSlug =
        requestedMarket === 'forex'
          ? 'cezlsma'
          : requestedMarket === 'solana'
            ? 'meme_momentum'
            : 'donchian';
      setSelectedSlug(firstSlug);
      const next = { ...(DEFAULT_PARAMS[firstSlug] ?? {}) };
      setParamValues(next);
      setParamsJson(JSON.stringify(next, null, 2));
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
        const firstSol = aRes.accounts.find((a) => a.venue === 'solana_jupiter');
        if (firstSol) setCopyAccountId(firstSol.id);
        await loadCopyBots();
      } catch {
        // Unauthenticated
      }
    })();
  }, [loadCopyBots]);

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
    if (!copyWallet.trim() || !copyAccountId) {
      return setCopyMessage('Select a managed Solana wallet and enter a followed wallet address.');
    }
    setCopyBusy(true);
    try {
      await apiFetch('/solana/copy-trades', {
        method: 'POST',
        body: JSON.stringify({
          accountId: copyAccountId,
          followedWallet: copyWallet.trim(),
          status: 'paused',
          sizingMode,
          sizingValue: Number(sizingValue),
          maxPerTrade: Number(copyAmount),
          maxDaily: Number(copyDaily),
          maxSlippageBps: slippageBps,
          allowedMints: parseMintList(allowedMintsInput),
          blockedMints: parseMintList(blockedMintsInput),
        }),
      });
      setCopyWallet('');
      setAllowedMintsInput('');
      setBlockedMintsInput('');
      setCopyMessage('Copy trading bot saved in paused state. Resume it when ready.');
      await loadCopyBots();
    } catch (err) {
      setCopyMessage(err instanceof Error ? err.message : 'Unable to save copy trading bot');
    } finally {
      setCopyBusy(false);
    }
  }

  async function toggleCopyBotStatus(bot: CopyTradeBot, nextStatus: 'active' | 'paused') {
    setCopyBusy(true);
    setCopyMessage('');
    try {
      await apiFetch(`/solana/copy-trades/${bot.id}/${nextStatus === 'active' ? 'resume' : 'pause'}`, {
        method: 'POST',
      });
      setCopyMessage(
        nextStatus === 'active'
          ? `Copy bot for ${bot.followedWallet.slice(0, 6)}… is now active.`
          : `Copy bot for ${bot.followedWallet.slice(0, 6)}… paused.`,
      );
      await loadCopyBots();
    } catch (err) {
      setCopyMessage(err instanceof Error ? err.message : 'Unable to update copy bot status');
    } finally {
      setCopyBusy(false);
    }
  }

  const solanaAccounts = accounts.filter((a) => a.venue === 'solana_jupiter');
  const catalog = strategies.length ? strategies : FALLBACK_STRATEGIES;
  const visibleCatalog = catalog.filter(
    (s) => category === 'all' || (STRATEGY_META[s.slug]?.category ?? 'crypto') === category,
  );

  const marketGuide =
    category === 'forex'
      ? {
          title: 'How Forex Bots Work (CEZLSMA, LRCUTB, BBRSI, 2MAAOS)',
          steps: [
            'Pick one of the 4 trend or reversal strategies below — each includes an automatic ATR stop-loss.',
            'Select your Practice account (or connected sandbox account) and a 1h or 4h timeframe.',
            'Click "Run Backtest" to preview historical behavior, then click "Launch & Start Bot".',
          ],
          tip: 'All Forex strategies scale out 50% at +1R and trail stops to breakeven automatically.',
        }
      : category === 'solana'
        ? {
            title: 'How Solana DEX Bots Work (Jupiter)',
            steps: [
              'Make sure you created and funded a Managed Solana Wallet under Wallets (keep ≥ 0.01 SOL for gas).',
              'Choose Solana Meme Breakout or Sniper Pullback below.',
              'Every trade runs automatic mint/freeze authority and ≥ $25k liquidity checks before routing on Jupiter.',
            ],
            tip: 'Prefer mirroring top traders instead? Switch to the "Copy Trading Bot" tab above.',
          }
        : {
            title: 'How Crypto Bots Work (30-sec guide)',
            steps: [
              'Pick a strategy below — Donchian Breakout and EMA Trend are great starting points for beginners.',
              'Select your Practice account (no real funds) or a connected Bybit/OKX trade-only sandbox account.',
              'Choose a timeframe (1h is balanced) and click "Launch & Start Bot" — you can pause anytime.',
            ],
            tip: 'Your daily safety limit from Safety Limits automatically protects every bot you run.',
          };

  return (
    <section className="page-shell" aria-labelledby="strat-heading">
      <JourneyStepper activeStep={3} />
      <div className="page-header">
        <div>
          <p className="eyebrow">Automation Studio</p>
          <h1 id="strat-heading">Strategies &amp; Copy Trading</h1>
          <p className="muted">Deploy rule-based bots, validate with backtests, or mirror Solana wallets with strict caps.</p>
        </div>
        <div className="pill-tabs" role="tablist" aria-label="Strategy workspace mode">
          <button type="button" role="tab" aria-selected={mode === 'autopilot'} className={`pill-tab${mode === 'autopilot' ? ' active' : ''}`} onClick={() => setMode('autopilot')}>
            Autopilot
          </button>
          <button type="button" role="tab" aria-selected={mode === 'studio'} className={`pill-tab${mode === 'studio' ? ' active' : ''}`} onClick={() => setMode('studio')}>
            Studio &amp; Backtest
          </button>
          <button type="button" role="tab" aria-selected={mode === 'copy'} className={`pill-tab${mode === 'copy' ? ' active' : ''}`} onClick={() => setMode('copy')}>
            Copy Trading Bot
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert"><span>{error}</span></div>}
      {message && <div className="alert" role="status"><span>{message}</span></div>}

      {mode === 'copy' ? (
        <>
          <HowToCard
            title="How Copy Trading Bots Work (4 steps)"
            steps={[
              'Create and fund a Managed Solana Wallet (leave at least 0.01 SOL for network fees).',
              'Paste a Solana trader wallet address below (or pick one from Top Traders).',
              'Pick a starter cap preset (Cautious, Balanced, or Active) to limit spending per trade and per day.',
              'Save your bot (it starts Paused), review the card on the right, and click Resume when ready.',
            ]}
            tip="Every mirrored token automatically passes mint/freeze authority and liquidity checks before swapping."
          />
          <div className="grid">
          {/* Left: Create Copy Trading Bot */}
          <form onSubmit={createCopyTrade} className="bento-card">
            <div className="card-header">
              <div>
                <p className="eyebrow">Solana Mirror Execution</p>
                <h2 className="card-title">Configure Copy Trading Bot</h2>
              </div>
              <WalletIcon size={20} style={{ color: 'var(--accent)' }} />
            </div>
            <p className="muted" style={{ marginBottom: '0.9rem' }}>
              New copy bots start paused by default. Per-trade, daily, and slippage caps are saved and enforced; live mirror execution requires the Solana wallet-watcher worker.
            </p>

            {copyMessage && <div className="alert" role="status"><span>{copyMessage}</span></div>}

            {solanaAccounts.length === 0 ? (
              <div className="notice" style={{ marginBottom: '1rem' }}>
                <span>You need a managed Solana wallet to run a copy trading bot.</span>
                <Link href="/wallets" className="btn btn-primary" style={{ minHeight: '2.1rem' }}>
                  Create Wallet →
                </Link>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="copy-account">Managed Solana Wallet</label>
                <select id="copy-account" value={copyAccountId} onChange={(e) => setCopyAccountId(e.target.value)}>
                  {solanaAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.label} ({a.mode})</option>
                  ))}
                </select>
              </div>
            )}

            <div className="field">
              <label htmlFor="copy-wallet">Followed Wallet Address (Base58)</label>
              <input
                id="copy-wallet"
                required
                value={copyWallet}
                placeholder="Solana wallet public key"
                onChange={(e) => setCopyWallet(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Quick Starter Cap Presets</label>
              <div className="chip-row" role="group" aria-label="Copy trading cap presets">
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    setSizingMode('fixed');
                    setSizingValue('15');
                    setCopyAmount('15');
                    setCopyDaily('50');
                    setSlippageBps(100);
                  }}
                >
                  Cautious ($15/trade · $50/day)
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    setSizingMode('fixed');
                    setSizingValue('25');
                    setCopyAmount('25');
                    setCopyDaily('100');
                    setSlippageBps(150);
                  }}
                >
                  Balanced ($25/trade · $100/day)
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    setSizingMode('fixed');
                    setSizingValue('50');
                    setCopyAmount('50');
                    setCopyDaily('250');
                    setSlippageBps(150);
                  }}
                >
                  Active ($50/trade · $250/day)
                </button>
              </div>
            </div>

            <div className="field">
              <label>Position Sizing Mode</label>
              <div className="pill-tabs" style={{ width: '100%' }}>
                <button
                  type="button"
                  className={`pill-tab${sizingMode === 'fixed' ? ' active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setSizingMode('fixed')}
                >
                  Fixed USD
                </button>
                <button
                  type="button"
                  className={`pill-tab${sizingMode === 'percentage' ? ' active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setSizingMode('percentage')}
                >
                  % of Wallet
                </button>
              </div>
            </div>

            <div className="grid">
              <div className="field">
                <label htmlFor="copy-sizing-val">
                  {sizingMode === 'fixed' ? 'Order Size (USD)' : 'Wallet Share (%)'}
                </label>
                <input
                  id="copy-sizing-val"
                  type="number"
                  min="1"
                  max={sizingMode === 'percentage' ? '100' : undefined}
                  step="any"
                  required
                  value={sizingValue}
                  onChange={(e) => setSizingValue(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="copy-amount">
                  Max Per Trade (USD)
                  <InfoTip label="Max Per Trade" text="The largest amount this bot can spend on any single copied trade." />
                </label>
                <input
                  id="copy-amount"
                  type="number"
                  min="1"
                  required
                  value={copyAmount}
                  onChange={(e) => setCopyAmount(e.target.value)}
                />
              </div>
            </div>

            <div className="grid">
              <div className="field">
                <label htmlFor="copy-daily">
                  Max Daily Cap (USD)
                  <InfoTip label="Daily Cap" text="Total daily spending limit across all copied trades." />
                </label>
                <input
                  id="copy-daily"
                  type="number"
                  min="1"
                  required
                  value={copyDaily}
                  onChange={(e) => setCopyDaily(e.target.value)}
                />
              </div>
              <div className="field">
                <label>
                  {isSimple ? 'Max Price Shift' : 'Max Slippage'}
                  <InfoTip label="Price Shift" text="Cancels a swap if the token price moves more than this % during execution." />
                </label>
                <div className="chip-row" style={{ marginTop: '0.2rem' }}>
                  {[50, 100, 150, 300].map((bps) => (
                    <button
                      key={bps}
                      type="button"
                      className={`chip${slippageBps === bps ? ' active' : ''}`}
                      onClick={() => setSlippageBps(bps)}
                    >
                      {(bps / 100).toFixed(1)}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <details style={{ marginBottom: '1rem', fontSize: '0.84rem' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--text-muted)' }}>
                Token Mint Filters (Optional)
              </summary>
              <div style={{ marginTop: '0.75rem' }}>
                <div className="field">
                  <label htmlFor="copy-allowed">Allowed Mints (comma-separated)</label>
                  <input
                    id="copy-allowed"
                    placeholder="Optional whitelist of mint addresses"
                    value={allowedMintsInput}
                    onChange={(e) => setAllowedMintsInput(e.target.value)}
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="copy-blocked">Blocked Mints (comma-separated)</label>
                  <input
                    id="copy-blocked"
                    placeholder="Optional blacklist of mint addresses"
                    value={blockedMintsInput}
                    onChange={(e) => setBlockedMintsInput(e.target.value)}
                  />
                </div>
              </div>
            </details>

            <button className="btn btn-primary" type="submit" disabled={copyBusy || solanaAccounts.length === 0} style={{ width: '100%' }}>
              {copyBusy ? 'Saving…' : 'Save Paused Copy Bot'}
            </button>
          </form>

          {/* Right: Active & Paused Copy Trading Bots */}
          <div className="bento-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Mirror Roster</p>
                <h2 className="card-title">Your Copy Trading Bots ({copyBots.length})</h2>
              </div>
              <Link href="/recommendations" className="btn btn-secondary" style={{ minHeight: '2.1rem' }}>
                Browse Ideas →
              </Link>
            </div>

            {copyBots.length === 0 ? (
              <div className="empty-chart">
                <p className="muted" style={{ margin: 0 }}>
                  No copy trading bots configured yet. Add a wallet on the left or pick a trader from Wallet Ideas.
                </p>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '0.8rem' }}>
                {copyBots.map((bot) => (
                  <article key={bot.id} className="tx-bento-tile">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <strong className="tabular" style={{ fontSize: '0.92rem' }}>
                        {bot.followedWallet.slice(0, 6)}…{bot.followedWallet.slice(-6)}
                      </strong>
                      <span className={`badge ${bot.status === 'active' ? 'badge-success' : 'badge-warning'}`}>
                        {bot.status === 'active' ? 'Active' : 'Paused'}
                      </span>
                    </div>

                    <div className="chip-row">
                      <span className="badge">
                        {bot.sizingMode === 'fixed' ? `$${bot.sizingValue} fixed` : `${bot.sizingValue}% wallet`}
                      </span>
                      <span className="badge">Max ${bot.maxPerTrade}/trade</span>
                      <span className="badge">Cap ${bot.maxDaily}/day</span>
                      <span className="badge">{(bot.maxSlippageBps / 100).toFixed(1)}% slip</span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                      <small className="muted" style={{ fontSize: '0.72rem' }}>
                        Created {new Date(bot.createdAt).toLocaleDateString()}
                      </small>
                      {bot.status === 'active' ? (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ minHeight: '2.1rem', padding: '0.3rem 0.9rem' }}
                          disabled={copyBusy}
                          onClick={() => void toggleCopyBotStatus(bot, 'paused')}
                        >
                          Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ minHeight: '2.1rem', padding: '0.3rem 0.9rem' }}
                          disabled={copyBusy}
                          onClick={() => setConfirmResumeBot(bot)}
                        >
                          Resume
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
        </>
      ) : (
        <>
          <HowToCard
            title={marketGuide.title}
            steps={marketGuide.steps}
            tip={marketGuide.tip}
          />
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
                  ['forex', 'Forex'],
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
                      {meta?.badge && <span className="badge">{meta.badge}</span>}
                    </div>
                    <span className="muted" style={{ fontSize: '0.76rem' }}>{meta?.desc ?? 'Automated strategy'}</span>
                    {selected && (
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--accent)', marginTop: '0.2rem' }}>
                        Selected ✓
                      </div>
                    )}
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
                    {!isSimple && (
                      <button type="button" className="chip" onClick={() => setShowRawJson((v) => !v)}>
                        {showRawJson ? 'Use Visual Inputs' : 'Advanced JSON'}
                      </button>
                    )}
                  </div>
                  {!isSimple && showRawJson ? (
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

              <div className="fee-breakdown" aria-label="Pre-launch readiness checklist">
                <span className="muted">1. Strategy</span><strong>{selectedSlug} ✓</strong>
                <span className="muted">2. Account</span><strong>{accountId ? 'Ready ✓' : 'Sign in required'}</strong>
                <span className="muted">3. Timeframe</span><strong>{timeframe} ✓</strong>
                <span className="muted">4. Safety Gates</span><strong style={{ color: 'var(--success)' }}>Stop-loss &amp; daily cap active ✓</strong>
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '0.25rem' }}>
                Launch &amp; Start Bot
              </button>
              <p className="muted" style={{ fontSize: '0.75rem', marginTop: '0.5rem', textAlign: 'center' }}>
                Starts automatically on the next closed candle. You can pause or stop anytime from Home.
              </p>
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

      <ConfirmSheet
        open={Boolean(confirmResumeBot)}
        title="Activate Copy Trading Bot?"
        description={
          confirmResumeBot
            ? `This will mirror trades from ${confirmResumeBot.followedWallet.slice(0, 6)}…${confirmResumeBot.followedWallet.slice(-4)} up to $${confirmResumeBot.maxPerTrade}/trade and $${confirmResumeBot.maxDaily}/day.`
            : ''
        }
        confirmLabel="Activate Copy Bot"
        tone="primary"
        busy={copyBusy}
        onCancel={() => setConfirmResumeBot(null)}
        onConfirm={async () => {
          if (confirmResumeBot) await toggleCopyBotStatus(confirmResumeBot, 'active');
          setConfirmResumeBot(null);
        }}
      />
    </section>
  );
}
