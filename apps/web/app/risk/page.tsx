'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';
import { RiskArcGauge } from '../../components/ui/Charts';
import { BellIcon, ShieldIcon } from '../../components/ui/Icons';
import { CopyButton } from '../../components/ui/CopyButton';
import { useUiMode } from '../../components/ui/UiModeContext';
import { InfoTip } from '../../components/ui/InfoTip';

interface TelegramSettings {
  tradeOpened: boolean;
  tradeClosed: boolean;
  partialTaken: boolean;
  slMoved: boolean;
  dailySummary: boolean;
  drawdownWarning: boolean;
  killSwitch: boolean;
}

const ALERT_LABELS: Array<{ key: keyof TelegramSettings; title: string; desc: string }> = [
  { key: 'tradeOpened', title: 'Trade Opened', desc: 'Instant fill alert when a bot opens a position' },
  { key: 'tradeClosed', title: 'Trade Closed', desc: 'Final realized P&L and exit reason' },
  { key: 'partialTaken', title: 'Partial Take-Profit (+1R)', desc: 'Notification when 50% is scaled out' },
  { key: 'slMoved', title: 'Stop Moved to Breakeven', desc: 'Alert when trailing stop locks in zero risk' },
  { key: 'dailySummary', title: 'Daily Portfolio Summary', desc: 'End-of-day equity and drawdown digest' },
  { key: 'drawdownWarning', title: 'Drawdown Warning', desc: 'Alert when approaching daily loss cap' },
  { key: 'killSwitch', title: 'Kill Switch Triggered', desc: 'Critical alert on emergency pause' },
];

export default function RiskPage() {
  const { isSimple } = useUiMode();
  const [dailyLossPercent, setDailyLossPercent] = useState(3);
  const [riskPercent, setRiskPercent] = useState(1);
  const [maxOpenTrades, setMaxOpenTrades] = useState(3);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [tg, setTg] = useState<TelegramSettings>({
    tradeOpened: true,
    tradeClosed: true,
    partialTaken: true,
    slMoved: true,
    dailySummary: true,
    drawdownWarning: true,
    killSwitch: true,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [rRes, tRes] = await Promise.all([
          apiFetch<{
            settings: {
              dailyLossPercent: number;
              riskPercent: number;
              maxOpenTrades: number;
            };
          }>('/risk-settings'),
          apiFetch<{ linked: boolean; settings: TelegramSettings }>('/telegram/settings'),
        ]);
        setDailyLossPercent(rRes.settings.dailyLossPercent);
        setRiskPercent(rRes.settings.riskPercent);
        setMaxOpenTrades(rRes.settings.maxOpenTrades);
        setLinked(tRes.linked);
        setTg(tRes.settings);
        setLoaded(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load saved risk settings.');
      }
    })();
  }, []);

  async function saveRisk(e: FormEvent) {
    e.preventDefault();
    if (!loaded) return setError('Load your saved risk settings before editing them.');
    setError(null);
    try {
      await apiFetch('/risk-settings', {
        method: 'PUT',
        body: JSON.stringify({ dailyLossPercent, riskPercent, maxOpenTrades }),
      });
      setMessage('Risk settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save risk');
    }
  }

  async function generateLinkCode() {
    setError(null);
    try {
      const data = await apiFetch<{ linkCode: string }>('/telegram/link-code', {
        method: 'POST',
      });
      setLinkCode(data.linkCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate code');
    }
  }

  async function saveTelegram(e: FormEvent) {
    e.preventDefault();
    if (!loaded) return setError('Load your saved alert settings before editing them.');
    setError(null);
    try {
      await apiFetch('/telegram/settings', {
        method: 'PUT',
        body: JSON.stringify(tg),
      });
      setMessage('Telegram notification preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  }

  // Normalized risk score (0–100) for the Image 1 horizontal segmented bar & half-arc gauges
  const dailyPctNorm = Math.min(100, (dailyLossPercent / 25) * 100);
  const tradePctNorm = Math.min(100, (riskPercent / 10) * 100);
  const openPctNorm = Math.min(100, (maxOpenTrades / 25) * 100);
  const overallScore = Math.round((dailyPctNorm * 0.45) + (tradePctNorm * 0.35) + (openPctNorm * 0.2));
  const riskBand = overallScore <= 30 ? 'Low Risk' : overallScore <= 65 ? 'Moderate Risk' : 'High Risk';
  const riskColor = overallScore <= 30 ? '#2EE59D' : overallScore <= 65 ? '#F4DF56' : '#FF6B4A';

  return (
    <section className="page-shell" aria-labelledby="risk-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Portfolio Guardrails</p>
          <h1 id="risk-heading">Portfolio Risk Score</h1>
          <p className="muted">Hard risk gates evaluate every order before execution and fail closed.</p>
        </div>
        <span className="badge" style={{ color: riskColor, borderColor: riskColor }}>
          <ShieldIcon size={14} />
          <span>{riskBand} · {overallScore}/100</span>
        </span>
      </div>

      {!loaded && (
        <div className="notice" role="status">
          Saved settings unavailable. The values below are form defaults until your account loads.
        </div>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="alert" role="status">
          <span>{message}</span>
        </div>
      )}

      {/* Horizontal Risk Score Bar + One-Tap Presets */}
      <div className="bento-card">
        <div className="section-heading" style={{ marginBottom: '0.5rem' }}>
          <strong>Overall Risk Posture</strong>
          <div className="chip-row" role="group" aria-label="Risk presets">
            <button type="button" className="chip" onClick={() => { setDailyLossPercent(2); setRiskPercent(0.5); setMaxOpenTrades(2); }}>
              Conservative
            </button>
            <button type="button" className="chip" onClick={() => { setDailyLossPercent(3); setRiskPercent(1); setMaxOpenTrades(3); }}>
              Balanced
            </button>
            <button type="button" className="chip" onClick={() => { setDailyLossPercent(5); setRiskPercent(2); setMaxOpenTrades(6); }}>
              Aggressive
            </button>
          </div>
        </div>
        <div className="risk-score-bar">
          <div className="risk-score-fill" style={{ width: `${Math.max(8, overallScore)}%`, background: riskColor }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }} className="muted">
          <span>Low Risk</span>
          <span>Balanced ({overallScore}%)</span>
          <span>High Risk</span>
        </div>
      </div>

      {/* Half-Arc Risk Gauge Cards + Synced Range Sliders */}
      <form onSubmit={saveRisk} className="page-shell" style={{ gap: '0.9rem' }}>
        <div className="grid">
          <div className="risk-gauge-card">
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="eyebrow">
                {isSimple ? 'Daily Safety Limit' : 'Daily Loss Cap'}
                <InfoTip label="Daily Safety Limit" text="Automatically pauses trading for the day if losses reach this %." />
              </p>
              <div className="tabular" style={{ fontSize: '2rem', fontWeight: 700, margin: '0.2rem 0' }}>
                {dailyLossPercent}%
              </div>
              <input
                id="r-daily"
                aria-label="Daily Loss Cap (%)"
                className="range-slider"
                type="range"
                step="0.5"
                min="0.5"
                max="25"
                value={dailyLossPercent}
                onChange={(e) => setDailyLossPercent(Number(e.target.value))}
              />
            </div>
            <RiskArcGauge percent={dailyPctNorm} color="#FF6B4A" label="Daily Loss Cap" />
          </div>

          <div className="risk-gauge-card">
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="eyebrow">
                {isSimple ? 'Size Per Trade' : 'Risk Per Trade'}
                <InfoTip label="Size Per Trade" text="Maximum % of your portfolio risked on any single trade." />
              </p>
              <div className="tabular" style={{ fontSize: '2rem', fontWeight: 700, margin: '0.2rem 0' }}>
                {riskPercent}%
              </div>
              <input
                id="r-trade"
                aria-label="Risk Per Trade (%)"
                className="range-slider"
                type="range"
                step="0.25"
                min="0.25"
                max="10"
                value={riskPercent}
                onChange={(e) => setRiskPercent(Number(e.target.value))}
              />
            </div>
            <RiskArcGauge percent={tradePctNorm} color="#F4DF56" label="Risk Per Trade" />
          </div>

          <div className="risk-gauge-card">
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="eyebrow">Max Open Trades</p>
              <div className="tabular" style={{ fontSize: '2rem', fontWeight: 700, margin: '0.2rem 0' }}>
                {maxOpenTrades}
              </div>
              <input
                id="r-max"
                aria-label="Max Open Trades"
                className="range-slider"
                type="range"
                min="1"
                max="25"
                value={maxOpenTrades}
                onChange={(e) => setMaxOpenTrades(Number(e.target.value))}
              />
            </div>
            <RiskArcGauge percent={openPctNorm} color="#2EE59D" label="Max Open Trades" />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn btn-primary">
            Save Risk Limits
          </button>
        </div>
      </form>

      {/* Telegram Control & iOS-Style Alert Toggles */}
      <div className="bento-card">
        <div className="section-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <BellIcon size={20} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="card-title">Telegram Bot &amp; Alerts</h2>
              <p className="muted">Control bots and receive real-time trade &amp; drawdown alerts.</p>
            </div>
          </div>
          <span className={`badge ${linked ? 'badge-success' : 'badge-warning'}`}>
            {linked ? 'Telegram Linked' : 'Not Linked'}
          </span>
        </div>

        <div className="button-row">
          <button type="button" className="btn btn-secondary" onClick={generateLinkCode}>
            Generate One-Time Link Code
          </button>
          {linkCode && (
            <div className="notice" style={{ marginBottom: 0 }}>
              <span>
                Send in Telegram:{' '}
                <code className="tabular" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                  /link {linkCode}
                </code>
              </span>
              <CopyButton value={`/link ${linkCode}`} label="Copy command" />
            </div>
          )}
        </div>

        <form onSubmit={saveTelegram}>
          {ALERT_LABELS.map((item) => (
            <div key={item.key} className="toggle-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{item.title}</div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>{item.desc}</div>
              </div>
              <label className="toggle-switch" style={{ marginBottom: 0 }}>
                <input
                  type="checkbox"
                  checked={tg[item.key]}
                  onChange={(e) => setTg({ ...tg, [item.key]: e.target.checked })}
                  aria-label={item.title}
                />
                <span className="toggle-track" />
              </label>
            </div>
          ))}
          <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              Save Alert Preferences
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
