'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';

const QUESTIONS = [
  '1. How much trading experience do you have?',
  '2. How would you react to a 10% drawdown?',
  '3. What is your preferred holding period?',
  '4. How much of your portfolio is allocated to automated bots?',
  '5. How comfortable are you with volatile crypto markets?',
];

export default function OnboardingPage() {
  const [answers, setAnswers] = useState([2, 2, 2, 2, 2]);
  const [profile, setProfile] = useState<string | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [liveStatus, setLiveStatus] = useState<{
    paperCompleted: boolean;
    disclosedAt: string | null;
    totpEnabled: boolean;
    liveUnlocked: boolean;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshMe() {
    try {
      const data = await apiFetch<{
        user: {
          riskProfile: string | null;
          paperCompleted: boolean;
          disclosedAt: string | null;
          totpEnabled: boolean;
          liveUnlocked: boolean;
        };
      }>('/auth/me');
      setProfile(data.user.riskProfile);
      setLiveStatus(data.user);
    } catch {
      // Unauthenticated
    }
  }

  useEffect(() => {
    void refreshMe();
  }, []);

  async function submitQuiz(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const data = await apiFetch<{ profile: string }>('/onboarding/quiz', {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setProfile(data.profile);
      setMessage(`Assigned risk preset: ${data.profile}`);
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz submission failed');
    }
  }

  async function acceptDisclosure() {
    setError(null);
    try {
      await apiFetch('/onboarding/disclosure', {
        method: 'POST',
        body: JSON.stringify({ version: '2026-01', accepted: true }),
      });
      setMessage('Risk disclosure accepted.');
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disclosure failed');
    }
  }

  async function setup2fa() {
    setError(null);
    try {
      const data = await apiFetch<{ secret: string }>('/auth/2fa/setup', {
        method: 'POST',
      });
      setTotpSecret(data.secret);
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA setup failed');
    }
  }

  async function verify2fa(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const data = await apiFetch<{ recoveryCodes: string[] }>(
        '/auth/2fa/verify',
        {
          method: 'POST',
          body: JSON.stringify({ code: totpCode }),
        },
      );
      setRecoveryCodes(data.recoveryCodes);
      setMessage('2FA enabled! Save your recovery codes.');
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA verification failed');
    }
  }

  return (
    <section aria-labelledby="onb-heading">
      <h1 id="onb-heading">Onboarding, Risk Disclosure &amp; 2FA</h1>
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

      {liveStatus && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h2>Live Mode Unlock Checklist</h2>
          <ul>
            <li>
              Paper period completed:{' '}
              {liveStatus.paperCompleted ? 'Yes' : 'Pending'}
            </li>
            <li>
              Risk disclosure accepted:{' '}
              {liveStatus.disclosedAt ? 'Yes' : 'Pending'}
            </li>
            <li>2FA enabled: {liveStatus.totpEnabled ? 'Yes' : 'Pending'}</li>
            <li>
              <strong>
                Live/Sandbox unlocked:{' '}
                {liveStatus.liveUnlocked ? 'Unlocked' : 'Locked (Paper only)'}
              </strong>
            </li>
          </ul>
          <button
            type="button"
            className="btn"
            onClick={acceptDisclosure}
          >
            Accept Risk Disclosure (v2026-01)
          </button>
        </div>
      )}

      <div className="grid">
        <div className="card">
          <h2>5-Question Risk Quiz</h2>
          {profile && (
            <p>
              Current preset: <span className="badge">{profile}</span>
            </p>
          )}
          <form onSubmit={submitQuiz}>
            {QUESTIONS.map((q, idx) => (
              <div className="field" key={q}>
                <label htmlFor={`q-${idx}`}>{q}</label>
                <select
                  id={`q-${idx}`}
                  value={answers[idx]}
                  onChange={(e) => {
                    const next = [...answers];
                    next[idx] = Number(e.target.value);
                    setAnswers(next);
                  }}
                >
                  <option value={1}>Conservative (1)</option>
                  <option value={2}>Balanced (2)</option>
                  <option value={3}>Aggressive (3)</option>
                </select>
              </div>
            ))}
            <button type="submit" className="btn btn-primary">
              Save Risk Profile
            </button>
          </form>
        </div>

        <div className="card">
          <h2>TOTP Two-Factor Authentication</h2>
          <button type="button" className="btn" onClick={setup2fa}>
            Generate 2FA Secret
          </button>
          {totpSecret && (
            <div style={{ marginTop: '0.75rem' }}>
              <p>
                Secret: <code>{totpSecret}</code>
              </p>
              <form onSubmit={verify2fa}>
                <div className="field">
                  <label htmlFor="totp-verify">6-Digit Code</label>
                  <input
                    id="totp-verify"
                    type="text"
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary">
                  Verify &amp; Enable 2FA
                </button>
              </form>
            </div>
          )}
          {recoveryCodes.length > 0 && (
            <div style={{ marginTop: '0.75rem' }}>
              <h3>Recovery Codes</h3>
              <ul>
                {recoveryCodes.map((c) => (
                  <li key={c}>
                    <code>{c}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
