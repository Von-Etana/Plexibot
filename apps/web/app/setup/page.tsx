'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { CheckCircleIcon, RocketIcon } from '../../components/ui/Icons';

type Me = {
  emailVerified: boolean;
  totpEnabled: boolean;
  riskProfile: string | null;
  paperCompleted: boolean;
  disclosedAt: string | null;
  liveUnlocked: boolean;
};

const steps = [
  { key: 'emailVerified', title: 'Verify your email', body: 'Keep account recovery and notifications reliable.', href: '/onboarding?step=account' },
  { key: 'riskProfile', title: 'Choose your risk profile', body: 'Set stop-loss and exposure limits that match your experience.', href: '/onboarding?step=quiz' },
  { key: 'disclosedAt', title: 'Review the risk disclosure', body: 'Understand how paper and live execution differ.', href: '/onboarding?step=disclosure' },
  { key: 'totpEnabled', title: 'Enable two-factor security', body: 'Protect swaps, withdrawals, and live controls.', href: '/onboarding?step=2fa' },
  { key: 'paperCompleted', title: 'Complete paper trading', body: 'Practice with simulated funds before live access.', href: '/dashboard' },
] as const;

export default function SetupPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void apiFetch<{ user: Me }>('/auth/me')
      .then((x) => setMe(x.user))
      .catch((e) => setError(e instanceof Error ? e.message : 'Sign in to view setup'));
  }, []);

  const complete = me ? steps.filter((s) => Boolean(me[s.key])).length : 0;
  const pct = Math.round((complete / steps.length) * 100);
  const next = me ? steps.find((s) => !me[s.key]) : null;

  return (
    <section className="page-shell" aria-labelledby="setup-heading" style={{ maxWidth: 820, margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <p className="eyebrow">Setup Hub</p>
          <h1 id="setup-heading">Get safely trading</h1>
          <p className="muted">Complete the essentials once. Plexi keeps live features locked until your account is ready.</p>
        </div>
        <span className="badge badge-success">{complete}/{steps.length} complete ({pct}%)</span>
      </div>

      <div className="risk-score-bar" aria-label={`Setup progress ${pct}%`}>
        <div className="risk-score-fill" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
      </div>

      {error ? (
        <div className="notice" role="alert">
          <span>{error}.</span>
          <Link href="/dashboard" className="btn btn-primary">Sign in</Link>
        </div>
      ) : (
        <>
          <div className="bento-card-yellow">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                <span className="yellow-icon-orb"><RocketIcon size={18} /></span>
                <div>
                  <p className="eyebrow">Recommended Next Step</p>
                  <strong style={{ fontSize: '1.08rem', color: '#090a0c' }}>
                    {next ? next.title : 'Your account is ready for live eligibility checks.'}
                  </strong>
                  {next && <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: 'rgba(9,10,12,0.78)' }}>{next.body}</p>}
                </div>
              </div>
              <Link
                href={next ? next.href : '/dashboard'}
                className="btn"
                style={{ background: '#0b0c0e', color: '#f4df56', borderColor: 'transparent' }}
              >
                {next ? 'Continue →' : 'Open Dashboard'}
              </Link>
            </div>
          </div>

          <div className="bento-card">
            <h2 className="card-title" style={{ marginBottom: '0.75rem' }}>Setup checklist</h2>
            {steps.map((step, index) => {
              const done = Boolean(me?.[step.key]);
              return (
                <div className="list-row" key={step.key}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <CheckCircleIcon
                      size={20}
                      style={{ color: done ? 'var(--success)' : 'var(--text-muted)', flexShrink: 0 }}
                    />
                    <span>
                      <strong>{index + 1}. {step.title}</strong>
                      <small className="muted">{step.body}</small>
                    </span>
                  </span>
                  {done ? (
                    <span className="badge badge-success">Complete</span>
                  ) : (
                    <Link href={step.href} className="btn btn-secondary" style={{ minHeight: '2.1rem', padding: '0.35rem 0.9rem' }}>
                      Start
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
