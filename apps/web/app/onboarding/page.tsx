'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';
import { CheckCircleIcon, LockIcon, RocketIcon, ShieldIcon } from '../../components/ui/Icons';
import { CopyButton } from '../../components/ui/CopyButton';
import { JourneyStepper } from '../../components/ui/JourneyGuide';

const QUESTIONS = [
  {
    prompt: 'How much trading experience do you have?',
    options: [
      { value: 1, label: 'Beginner', desc: 'Under 1 year' },
      { value: 2, label: 'Intermediate', desc: '1–3 years' },
      { value: 3, label: 'Experienced', desc: '3+ years' },
    ],
  },
  {
    prompt: 'How would you react to a 10% drawdown?',
    options: [
      { value: 1, label: 'Pause immediately', desc: 'Capital first' },
      { value: 2, label: 'Review limits', desc: 'Balanced' },
      { value: 3, label: 'Hold strategy', desc: 'High tolerance' },
    ],
  },
  {
    prompt: 'What is your preferred holding period?',
    options: [
      { value: 1, label: 'Short / tight', desc: 'Strict stops' },
      { value: 2, label: 'Swing (1h–1d)', desc: 'Moderate' },
      { value: 3, label: 'Multi-day trend', desc: 'Wider range' },
    ],
  },
  {
    prompt: 'Portfolio share allocated to automated bots?',
    options: [
      { value: 1, label: 'Under 10%', desc: 'Conservative' },
      { value: 2, label: '10% – 30%', desc: 'Balanced' },
      { value: 3, label: 'Over 30%', desc: 'Aggressive' },
    ],
  },
  {
    prompt: 'Comfort with volatile crypto markets?',
    options: [
      { value: 1, label: 'Low', desc: 'Prefer stability' },
      { value: 2, label: 'Moderate', desc: 'Measured risk' },
      { value: 3, label: 'High', desc: 'Active trader' },
    ],
  },
];

const WIZARD_STEPS = [
  { id: 'account', label: '1. Account' },
  { id: 'quiz', label: '2. Risk Quiz' },
  { id: 'disclosure', label: '3. Disclosure' },
  { id: '2fa', label: '4. 2FA Lock' },
  { id: 'ready', label: '5. Launch' },
] as const;

export default function OnboardingPage() {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState([2, 2, 2, 2, 2]);
  const [profile, setProfile] = useState<string | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [liveStatus, setLiveStatus] = useState<{
    emailVerified?: boolean;
    paperCompleted: boolean;
    disclosedAt: string | null;
    totpEnabled: boolean;
    liveUnlocked: boolean;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  async function refreshMe() {
    try {
      const data = await apiFetch<{
        user: {
          emailVerified?: boolean;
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
    const params = new URLSearchParams(window.location.search);
    const verify = params.get('verify');
    if (verify) {
      void apiFetch('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verify }),
      })
        .then(() => {
          setMessage('Email verified successfully.');
          void refreshMe();
        })
        .catch(() => setError('Verification link is invalid or expired.'));
    }
    setResetToken(params.get('reset'));
    const requestedStep = params.get('step');
    if (requestedStep) {
      const idx = WIZARD_STEPS.findIndex((s) => s.id === requestedStep);
      if (idx >= 0) setStep(idx);
    }
  }, []);

  async function resetPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetToken) return;
    setError(null);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, password: newPassword }),
      });
      setResetToken(null);
      setMessage('Password updated. You can sign in now.');
    } catch {
      setError('Reset link is invalid or expired.');
    }
  }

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
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz submission failed');
    }
  }

  async function acceptDisclosure() {
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/onboarding/disclosure', {
        method: 'POST',
        body: JSON.stringify({ version: '2026-01', accepted: true }),
      });
      setMessage('Risk disclosure accepted.');
      await refreshMe();
      setStep(3);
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
      const data = await apiFetch<{ recoveryCodes: string[] }>('/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      setRecoveryCodes(data.recoveryCodes);
      setMessage('2FA enabled! Save your recovery codes before continuing.');
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA verification failed');
    }
  }

  const quizScore = answers.reduce((sum, n) => sum + n, 0);
  const previewPreset =
    quizScore <= 7
      ? { name: 'Conservative', limits: '0.5% risk/trade · 2% daily cap' }
      : quizScore <= 11
        ? { name: 'Balanced', limits: '1.0% risk/trade · 3% daily cap' }
        : { name: 'Aggressive', limits: '2.0% risk/trade · 5% daily cap' };

  const stepComplete = [
    Boolean(liveStatus?.emailVerified),
    Boolean(profile),
    Boolean(liveStatus?.disclosedAt),
    Boolean(liveStatus?.totpEnabled),
    Boolean(liveStatus?.liveUnlocked),
  ];

  return (
    <section className="page-shell" aria-labelledby="onb-heading" style={{ maxWidth: 820, margin: '0 auto' }}>
      <JourneyStepper activeStep={1} />
      <div className="page-header">
        <div>
          <p className="eyebrow">Step {step + 1} of {WIZARD_STEPS.length}</p>
          <h1 id="onb-heading">Account Onboarding</h1>
          <p className="muted">Configure your risk guardrails, disclosure, and 2FA lock in under 2 minutes.</p>
        </div>
        <span className={`badge ${liveStatus?.liveUnlocked ? 'badge-success' : 'badge-warning'}`}>
          {liveStatus?.liveUnlocked ? 'Live Unlocked' : 'Paper Mode Active'}
        </span>
      </div>

      {/* Mobile-App Segmented Progress Bar */}
      <div className="wizard-progress" aria-label="Onboarding progress">
        {WIZARD_STEPS.map((s, i) => (
          <div key={s.id} className={`wizard-bar-seg${i <= step || stepComplete[i] ? ' done' : ''}`} />
        ))}
      </div>

      {/* Step Pill Navigation */}
      <div className="pill-tabs" role="tablist" aria-label="Onboarding steps">
        {WIZARD_STEPS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={step === i}
            className={`pill-tab${step === i ? ' active' : ''}`}
            onClick={() => setStep(i)}
          >
            {stepComplete[i] ? `✓ ${s.label}` : s.label}
          </button>
        ))}
      </div>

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

      {resetToken && (
        <form onSubmit={resetPassword} className="bento-card">
          <h2 className="card-title" style={{ marginBottom: '0.75rem' }}>Set a new password</h2>
          <div className="field">
            <label htmlFor="reset-pw">New password (min 8 characters)</label>
            <input
              id="reset-pw"
              type="password"
              minLength={8}
              maxLength={128}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" type="submit">Reset password</button>
        </form>
      )}

      {/* STEP 0: Account & Live Unlock Overview */}
      {step === 0 && (
        <div className="bento-card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Step 1</p>
              <h2 className="card-title">Live Mode Unlock Checklist</h2>
            </div>
            <ShieldIcon size={22} style={{ color: 'var(--accent)' }} />
          </div>

          {!liveStatus ? (
            <div className="notice">
              <span>Sign in on the Dashboard first to sync your onboarding progress.</span>
              <Link href="/dashboard" className="btn btn-primary">Sign in</Link>
            </div>
          ) : (
            <div>
              <div className="list-row">
                <span><strong>Email verification</strong><small className="muted">Required for recovery and security alerts</small></span>
                <span className={`badge ${liveStatus.emailVerified ? 'badge-success' : 'badge-warning'}`}>
                  {liveStatus.emailVerified ? 'Verified' : 'Pending'}
                </span>
              </div>
              <div className="list-row">
                <span><strong>Risk profile quiz</strong><small className="muted">Sets default stop-loss &amp; exposure caps</small></span>
                <span className={`badge ${profile ? 'badge-success' : 'badge-warning'}`}>
                  {profile ?? 'Pending'}
                </span>
              </div>
              <div className="list-row">
                <span><strong>Risk disclosure (v2026-01)</strong><small className="muted">Acknowledge automated execution risks</small></span>
                <span className={`badge ${liveStatus.disclosedAt ? 'badge-success' : 'badge-warning'}`}>
                  {liveStatus.disclosedAt ? 'Accepted' : 'Pending'}
                </span>
              </div>
              <div className="list-row">
                <span><strong>Two-factor security (2FA)</strong><small className="muted">Protects withdrawals, swaps &amp; /closeall</small></span>
                <span className={`badge ${liveStatus.totpEnabled ? 'badge-success' : 'badge-warning'}`}>
                  {liveStatus.totpEnabled ? 'Enabled' : 'Pending'}
                </span>
              </div>
              <div className="list-row">
                <span><strong>Paper trading period</strong><small className="muted">Practice with simulated funds first</small></span>
                <span className={`badge ${liveStatus.paperCompleted ? 'badge-success' : 'badge-warning'}`}>
                  {liveStatus.paperCompleted ? 'Complete' : 'In progress'}
                </span>
              </div>
            </div>
          )}

          <div className="button-row" style={{ marginTop: '1.25rem', marginBottom: 0, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={() => setStep(1)}>
              Start Risk Quiz →
            </button>
          </div>
        </div>
      )}

      {/* STEP 1: Interactive 5-Question Card Risk Quiz */}
      {step === 1 && (
        <form onSubmit={submitQuiz} className="bento-card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Step 2</p>
              <h2 className="card-title">5-Question Risk Profile</h2>
            </div>
            <span className="badge badge-success">
              Preview: {previewPreset.name} ({previewPreset.limits})
            </span>
          </div>

          <div style={{ display: 'grid', gap: '1.15rem' }}>
            {QUESTIONS.map((q, idx) => (
              <div key={q.prompt}>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  {idx + 1}. {q.prompt}
                </div>
                <div className="quiz-option-grid" role="radiogroup" aria-label={q.prompt}>
                  {q.options.map((opt) => {
                    const selected = answers[idx] === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`quiz-option-card${selected ? ' selected' : ''}`}
                        onClick={() => {
                          const next = [...answers];
                          next[idx] = opt.value;
                          setAnswers(next);
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{opt.label}</div>
                        <div className="muted" style={{ fontSize: '0.75rem' }}>{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="button-row" style={{ marginTop: '1.4rem', marginBottom: 0, justifyContent: 'space-between' }}>
            <button type="button" className="btn" onClick={() => setStep(0)}>← Back</button>
            <button type="submit" className="btn btn-primary">Save Risk Profile &amp; Continue →</button>
          </div>
        </form>
      )}

      {/* STEP 2: Risk Disclosure */}
      {step === 2 && (
        <div className="bento-card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Step 3</p>
              <h2 className="card-title">Risk Disclosure (v2026-01)</h2>
            </div>
            <span className={`badge ${liveStatus?.disclosedAt ? 'badge-success' : 'badge-warning'}`}>
              {liveStatus?.disclosedAt ? 'Signed' : 'Action Needed'}
            </span>
          </div>
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: '1rem',
              padding: '1rem',
              fontSize: '0.86rem',
              color: 'var(--text-muted)',
              display: 'grid',
              gap: '0.6rem',
              marginBottom: '1.25rem',
            }}
          >
            <p style={{ margin: 0 }}>
              1. Algorithmic trading in cryptocurrency and forex markets carries substantial risk of loss and is not suitable for every investor.
            </p>
            <p style={{ margin: 0 }}>
              2. Plexi Bot provides automated execution software and hard risk gates, not investment advice. Past or simulated paper results do not guarantee future performance.
            </p>
            <p style={{ margin: 0 }}>
              3. API keys connected to Plexi Bot must never have withdrawal permissions enabled. Live mode remains locked until paper trading, disclosure, and 2FA are completed.
            </p>
          </div>

          <div className="button-row" style={{ marginBottom: 0, justifyContent: 'space-between' }}>
            <button type="button" className="btn" onClick={() => setStep(1)}>← Back</button>
            <button type="button" className="btn btn-primary" onClick={acceptDisclosure}>
              Accept Risk Disclosure →
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: 2FA Security Lock (Image 3 Inspired) */}
      {step === 3 && (
        <div className="bento-card">
          <div className="security-lock-orb">
            <LockIcon size={24} style={{ color: 'var(--accent)' }} />
            <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>
              {liveStatus?.totpEnabled ? '2FA Active' : 'Security Lock'}
            </span>
          </div>
          <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
            <h2 className="card-title">TOTP Two-Factor Authentication</h2>
            <p className="muted" style={{ marginTop: '0.25rem' }}>
              Protect live controls, swaps, and Telegram /closeall commands with an authenticator app.
            </p>
          </div>

          {!totpSecret && !liveStatus?.totpEnabled && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
              <button type="button" className="btn btn-primary" onClick={setup2fa}>
                Generate 2FA Secret
              </button>
            </div>
          )}

          {totpSecret && (
            <div style={{ display: 'grid', gap: '0.85rem' }}>
              <div className="notice" style={{ marginBottom: 0 }}>
                <span>
                  Authenticator Secret:{' '}
                  <code className="tabular" style={{ fontWeight: 700, color: 'var(--accent)' }}>{totpSecret}</code>
                </span>
                <CopyButton value={totpSecret} label="Copy secret" />
              </div>
              <form onSubmit={verify2fa}>
                <div className="field">
                  <label htmlFor="totp-verify">Enter 6-Digit Authenticator Code</label>
                  <input
                    id="totp-verify"
                    type="text"
                    inputMode="numeric"
                    placeholder="123456"
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                  Verify &amp; Enable 2FA
                </button>
              </form>
            </div>
          )}

          {recoveryCodes.length > 0 && (
            <div style={{ marginTop: '1rem' }}>
              <div className="section-heading" style={{ marginBottom: '0.5rem' }}>
                <p className="eyebrow">Save Your Recovery Codes</p>
                <CopyButton value={recoveryCodes.join('\n')} label="Copy all codes" />
              </div>
              <div className="tx-bento-grid">
                {recoveryCodes.map((c) => (
                  <div key={c} className="tx-bento-tile" style={{ padding: '0.6rem 0.8rem', textAlign: 'center' }}>
                    <code className="tabular" style={{ fontWeight: 700 }}>{c}</code>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="button-row" style={{ marginTop: '1.25rem', marginBottom: 0, justifyContent: 'space-between' }}>
            <button type="button" className="btn" onClick={() => setStep(2)}>← Back</button>
            <button type="button" className="btn btn-primary" onClick={() => setStep(4)}>
              Continue to Launch →
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: Choose Your Trading Path */}
      {step === 4 && (
        <div className="page-shell" style={{ gap: '1rem' }}>
          <div className="bento-card-yellow">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.65rem' }}>
              <span className="yellow-icon-orb"><RocketIcon size={18} /></span>
              <div>
                <p className="eyebrow">Step 5 · Choose Your Path</p>
                <h2 className="card-title" style={{ color: '#090a0c' }}>What would you like to trade first?</h2>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'rgba(9,10,12,0.82)' }}>
              Pick a track below. Plexi will guide you through funding or connecting an account and launching your first strategy in Practice Mode.
            </p>
          </div>

          <div className="grid">
            <Link href="/strategies?market=crypto" className="select-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>1. Crypto Bots</strong>
                <span className="badge">Paper / Bybit / OKX</span>
              </div>
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                Trade BTC, ETH, and major pairs with automated breakout, trend, or capped DCA bots.
              </span>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)', marginTop: '0.3rem' }}>
                Explore Crypto Bots →
              </span>
            </Link>

            <Link href="/strategies?market=forex" className="select-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>2. Forex Strategies</strong>
                <span className="badge">Paper Ready</span>
              </div>
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                Run disciplined trend &amp; reversal strategies (CEZLSMA, LRCUTB, BBRSI, 2MAAOS) with ATR stops.
              </span>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)', marginTop: '0.3rem' }}>
                Explore Forex Bots →
              </span>
            </Link>

            <Link href="/wallets?guided=1" className="select-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>3. Solana &amp; Copy Trading</strong>
                <span className="badge badge-warning">Jupiter DEX</span>
              </div>
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                Create and fund a managed Solana wallet to run DEX bots or copy top traders with strict caps.
              </span>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)', marginTop: '0.3rem' }}>
                Set Up Solana Wallet →
              </span>
            </Link>
          </div>

          <div className="button-row" style={{ marginBottom: 0, justifyContent: 'space-between' }}>
            <button type="button" className="btn" onClick={() => setStep(3)}>← Back</button>
            <Link href="/dashboard" className="btn btn-secondary">
              <CheckCircleIcon size={15} />
              <span>Go to Home Dashboard</span>
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
