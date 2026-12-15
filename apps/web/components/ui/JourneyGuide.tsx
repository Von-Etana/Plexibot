'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useUiMode } from './UiModeContext';
import { CheckCircleIcon, SparkleIcon } from './Icons';

const JOURNEY_STEPS = [
  { step: 1, label: '1. Safety Setup', href: '/onboarding' },
  { step: 2, label: '2. Fund / Connect', href: '/wallets' },
  { step: 3, label: '3. Choose Bot', href: '/strategies' },
  { step: 4, label: '4. Track Live', href: '/dashboard' },
] as const;

export function JourneyStepper({ activeStep }: { activeStep: 1 | 2 | 3 | 4 }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (window.localStorage.getItem('plexi_hide_journey') === '1') {
      setHidden(true);
    }
  }, []);

  if (hidden) return null;

  return (
    <div className="journey-bar" role="navigation" aria-label="Getting started journey">
      <div className="journey-steps">
        {JOURNEY_STEPS.map((item) => {
          const done = item.step < activeStep;
          const current = item.step === activeStep;
          return (
            <Link
              key={item.step}
              href={item.href}
              className={`journey-pill${current ? ' active' : ''}${done ? ' done' : ''}`}
              aria-current={current ? 'step' : undefined}
            >
              {done && <CheckCircleIcon size={13} />}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
      <button
        type="button"
        className="journey-dismiss"
        aria-label="Hide getting started guide"
        onClick={() => {
          setHidden(true);
          window.localStorage.setItem('plexi_hide_journey', '1');
        }}
      >
        Hide
      </button>
    </div>
  );
}

export function HowToCard({
  title,
  steps,
  tip,
}: {
  title: string;
  steps: string[];
  tip?: string;
}) {
  const { isSimple } = useUiMode();
  const [open, setOpen] = useState(true);

  useEffect(() => {
    setOpen(isSimple);
  }, [isSimple]);

  return (
    <div className="howto-card">
      <button
        type="button"
        className="howto-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          <SparkleIcon size={16} style={{ color: 'var(--accent)' }} />
          <strong>{title}</strong>
        </span>
        <span className="muted" style={{ fontSize: '0.76rem' }}>
          {open ? 'Hide guide ▲' : 'Show guide ▼'}
        </span>
      </button>

      {open && (
        <div className="howto-body">
          <ol className="howto-list">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {tip && (
            <p className="howto-tip">
              <strong>Tip:</strong> {tip}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
