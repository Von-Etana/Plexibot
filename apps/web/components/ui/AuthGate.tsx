'use client';

import Link from 'next/link';
import { LockIcon } from './Icons';

export function AuthGate({
  title = 'Sign in to continue',
  description = 'Connect your Plexi session to view live balances, risk limits, and trading controls.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="bento-card" style={{ maxWidth: 480, margin: '1rem auto', textAlign: 'center' }}>
      <div className="security-lock-orb" style={{ marginBottom: '0.85rem' }}>
        <LockIcon size={24} style={{ color: 'var(--accent)' }} />
        <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>Session Required</span>
      </div>
      <h2 className="card-title" style={{ marginBottom: '0.35rem' }}>{title}</h2>
      <p className="muted" style={{ marginBottom: '1.15rem' }}>{description}</p>
      <div className="button-row" style={{ justifyContent: 'center', marginBottom: 0 }}>
        <Link href="/dashboard" className="btn btn-primary">Sign in on Dashboard</Link>
        <Link href="/onboarding" className="btn btn-secondary">Start Onboarding</Link>
      </div>
    </div>
  );
}
