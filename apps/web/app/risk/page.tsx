'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';

interface TelegramSettings {
  tradeOpened: boolean;
  tradeClosed: boolean;
  partialTaken: boolean;
  slMoved: boolean;
  dailySummary: boolean;
  drawdownWarning: boolean;
  killSwitch: boolean;
}

export default function RiskPage() {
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
          apiFetch<{ linked: boolean; settings: TelegramSettings }>(
            '/telegram/settings',
          ),
        ]);
        setDailyLossPercent(rRes.settings.dailyLossPercent);
        setRiskPercent(rRes.settings.riskPercent);
        setMaxOpenTrades(rRes.settings.maxOpenTrades);
        setLinked(tRes.linked);
        setTg(tRes.settings);
      } catch {
        // Unauthenticated
      }
    })();
  }, []);

  async function saveRisk(e: FormEvent) {
    e.preventDefault();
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

  return (
    <section aria-labelledby="risk-heading">
      <h1 id="risk-heading">Risk Settings &amp; Telegram Alerts</h1>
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

      <div className="grid">
        <div className="card">
          <h2>Risk Limits</h2>
          <form onSubmit={saveRisk}>
            <div className="field">
              <label htmlFor="r-daily">Daily Loss Cap (%)</label>
              <input
                id="r-daily"
                type="number"
                step="0.5"
                min="0.5"
                max="25"
                value={dailyLossPercent}
                onChange={(e) => setDailyLossPercent(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="r-trade">Risk Per Trade (%)</label>
              <input
                id="r-trade"
                type="number"
                step="0.25"
                min="0.25"
                max="10"
                value={riskPercent}
                onChange={(e) => setRiskPercent(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="r-max">Max Open Trades</label>
              <input
                id="r-max"
                type="number"
                min="1"
                max="25"
                value={maxOpenTrades}
                onChange={(e) => setMaxOpenTrades(Number(e.target.value))}
              />
            </div>
            <button type="submit" className="btn btn-primary">
              Save Risk Limits
            </button>
          </form>
        </div>

        <div className="card">
          <h2>Telegram Linking &amp; Alerts</h2>
          <p>
            Status:{' '}
            <span className="badge">{linked ? 'Linked' : 'Not linked'}</span>
          </p>
          <button
            type="button"
            className="btn"
            onClick={generateLinkCode}
          >
            Generate One-Time Link Code
          </button>
          {linkCode && (
            <p style={{ marginTop: '0.5rem' }}>
              Send <code>/link {linkCode}</code> to the Plexi Telegram bot.
            </p>
          )}
          <form onSubmit={saveTelegram} style={{ marginTop: '1rem' }}>
            {(Object.keys(tg) as Array<keyof TelegramSettings>).map((key) => (
              <div className="field" key={key}>
                <label>
                  <input
                    type="checkbox"
                    checked={tg[key]}
                    onChange={(e) =>
                      setTg({ ...tg, [key]: e.target.checked })
                    }
                  />{' '}
                  {key}
                </label>
              </div>
            ))}
            <button type="submit" className="btn btn-primary">
              Save Alert Preferences
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
