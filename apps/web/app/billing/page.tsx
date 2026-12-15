'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { ShieldIcon } from '../../components/ui/Icons';
import { useUiMode } from '../../components/ui/UiModeContext';
import { PaystackLogo, StripeLogo } from '../../components/ui/BrandLogos';

interface PlanDef {
  id: 'free' | 'starter' | 'pro' | 'elite';
  name: string;
  interval: 'monthly';
  monthlyPrice: Record<'USD' | 'EUR' | 'NGN', number>;
  commissionRate: number;
  entitlements: {
    maxBots: number;
    maxExchanges: number;
    dailyBacktestQuota: number;
    liveTradingEnabled: boolean;
  };
}

interface CommissionRow {
  id: string;
  periodEnd: string;
  previousHigh: number;
  endingEquity: number;
  fee: number;
  entryHash: string;
  calculationInputs: Record<string, unknown>;
}

const FALLBACK_PLANS: PlanDef[] = [
  {
    id: 'free',
    name: 'Free (Paper Only)',
    interval: 'monthly',
    monthlyPrice: { USD: 0, EUR: 0, NGN: 0 },
    commissionRate: 0,
    entitlements: { maxBots: 1, maxExchanges: 1, dailyBacktestQuota: 5, liveTradingEnabled: false },
  },
  {
    id: 'starter',
    name: 'Starter Monthly',
    interval: 'monthly',
    monthlyPrice: { USD: 29, EUR: 27, NGN: 45000 },
    commissionRate: 0.15,
    entitlements: { maxBots: 3, maxExchanges: 2, dailyBacktestQuota: 25, liveTradingEnabled: true },
  },
  {
    id: 'pro',
    name: 'Pro Monthly',
    interval: 'monthly',
    monthlyPrice: { USD: 79, EUR: 73, NGN: 120000 },
    commissionRate: 0.1,
    entitlements: { maxBots: 10, maxExchanges: 5, dailyBacktestQuota: 200, liveTradingEnabled: true },
  },
  {
    id: 'elite',
    name: 'Elite Monthly',
    interval: 'monthly',
    monthlyPrice: { USD: 199, EUR: 185, NGN: 300000 },
    commissionRate: 0.05,
    entitlements: { maxBots: 50, maxExchanges: 20, dailyBacktestQuota: 1000, liveTradingEnabled: true },
  },
];

export default function BillingPage() {
  const { isSimple } = useUiMode();
  const [plans, setPlans] = useState<PlanDef[]>(FALLBACK_PLANS);
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'NGN'>('USD');
  const [provider, setProvider] = useState<'stripe' | 'paystack'>('stripe');
  const [activePlan, setActivePlan] = useState<string>('free');
  const [pendingPlan, setPendingPlan] = useState<string | null>(null);
  const [ledger, setLedger] = useState<CommissionRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [billingLoaded, setBillingLoaded] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const pRes = await apiFetch<{ plans: PlanDef[] }>('/billing/plans');
        if (pRes.plans?.length) setPlans(pRes.plans);
        const sRes = await apiFetch<{ effectivePlan: string; pendingSubscription: { plan: string } | null }>('/billing/subscription');
        setActivePlan(sRes.effectivePlan);
        setPendingPlan(sRes.pendingSubscription?.plan ?? null);
        setBillingLoaded(true);
        const cRes = await apiFetch<{ ledger: CommissionRow[] }>('/billing/commission-breakdown');
        setLedger(cRes.ledger);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Billing status unavailable.');
      }
    })();
  }, []);

  async function subscribe(planId: 'starter' | 'pro' | 'elite') {
    if (!billingLoaded) return setError('Load your billing status before starting checkout.');
    setError(null);
    setNotice(null);
    try {
      const changing = activePlan !== 'free';
      const res = await apiFetch<{ checkout?: { checkoutUrl: string; externalId: string; amount: number; currency: string }; subscription?: { plan: string } }>(
        changing ? '/billing/change-plan' : '/billing/checkout',
        {
          method: 'POST',
          body: JSON.stringify(changing ? { plan: planId } : { plan: planId, currency, provider }),
        },
      );
      if (res.checkout?.checkoutUrl) {
        setNotice('Redirecting to checkout. Your plan activates after payment is confirmed.');
        window.location.assign(res.checkout.checkoutUrl);
      } else {
        setNotice('Plan change requested. Your billing status will update after provider confirmation.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
    }
  }

  async function exportData() {
    setError(null);
    try {
      const data = await apiFetch<{ exportedAt: string }>('/account/export', { method: 'POST' });
      setNotice(`Data export generated at ${data.exportedAt}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in required to export data');
    }
  }

  async function cancelSubscription() {
    setError(null);
    try {
      await apiFetch('/billing/cancel', { method: 'POST' });
      setNotice('Renewal canceled. Your current plan remains available until the paid period ends.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Cancellation failed'); }
  }

  return (
    <section className="page-shell" aria-labelledby="billing-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Subscriptions &amp; Performance Fees</p>
          <h1 id="billing-heading">Monthly Plans &amp; HWM Commission</h1>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
            <span className="badge badge-success">
              Plan: {billingLoaded ? activePlan.toUpperCase() : 'UNAVAILABLE'}
            </span>
            {pendingPlan && <span className="badge badge-warning">{pendingPlan.toUpperCase()} pending</span>}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="pill-tabs" role="group" aria-label="Billing currency">
            {(['USD', 'EUR', 'NGN'] as const).map((c) => (
              <button key={c} type="button" className={`pill-tab${currency === c ? ' active' : ''}`} onClick={() => setCurrency(c)}>
                {c}
              </button>
            ))}
          </div>
          <div className="pill-tabs" role="group" aria-label="Payment provider">
            <button type="button" className={`pill-tab${provider === 'stripe' ? ' active' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }} onClick={() => setProvider('stripe')}>
              <StripeLogo size={15} />
              <span>Stripe</span>
            </button>
            <button type="button" className={`pill-tab${provider === 'paystack' ? ' active' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }} onClick={() => setProvider('paystack')}>
              <PaystackLogo size={15} />
              <span>Paystack</span>
            </button>
          </div>
          {activePlan !== 'free' && (
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmCancelOpen(true)}>
              Cancel renewal
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert"><span>{error}</span></div>}
      {notice && <div className="alert" role="status"><span>{notice}</span></div>}

      <div className="grid">
        {plans.map((p) => {
          const isPro = p.id === 'pro';
          const isCurrent = activePlan === p.id;
          return (
            <article
              key={p.id}
              className="bento-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.9rem',
                borderColor: isPro ? 'var(--accent)' : undefined,
                boxShadow: isPro ? '0 0 0 1px rgba(244, 223, 86, 0.28)' : undefined,
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <strong className="font-display" style={{ fontSize: '1.12rem' }}>{p.name}</strong>
                  {isCurrent ? (
                    <span className="badge badge-success">Current</span>
                  ) : isPro ? (
                    <span className="badge badge-warning">Most Popular</span>
                  ) : null}
                </div>
                <div className="kpi-value" style={{ marginTop: '0.55rem' }}>
                  {p.monthlyPrice[currency].toLocaleString()} {currency}
                  <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>/mo</span>
                </div>
                <div style={{ display: 'grid', gap: '0.4rem', marginTop: '0.85rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  <div>✓ Up to <strong>{p.entitlements.maxBots}</strong> active bots</div>
                  <div>✓ Up to <strong>{p.entitlements.maxExchanges}</strong> connected exchanges</div>
                  <div>✓ <strong>{p.entitlements.dailyBacktestQuota}</strong> backtests / day</div>
                  <div>✓ <strong>{(p.commissionRate * 100).toFixed(0)}%</strong> HWM fee on new profit only</div>
                </div>
              </div>

              {p.id !== 'free' && (
                <button
                  type="button"
                  className={`btn ${isPro ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ width: '100%' }}
                  onClick={() => subscribe(p.id as 'starter' | 'pro' | 'elite')}
                >
                  {activePlan === 'free' ? 'Subscribe Monthly' : isCurrent ? 'Current Plan' : 'Switch Plan'}
                </button>
              )}
            </article>
          );
        })}
      </div>

      <div className="bento-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Deposit &amp; Withdrawal Neutral</p>
            <h2 className="card-title">{isSimple ? 'Profit-Only Performance Fee' : 'High-Water-Mark Commission Ledger'}</h2>
          </div>
          <span className="badge badge-success"><ShieldIcon size={13} /> $0 Fee on Losses or Deposits</span>
        </div>
        <p className="muted" style={{ marginBottom: '0.85rem' }}>
          You only pay a performance fee when your trading profits reach a new all-time high — never on deposits or losing months.
        </p>

        {ledger.length === 0 ? (
          <p className="muted">
            No monthly commission entries yet. You are only charged when net trading profit exceeds your previous high-water mark.
          </p>
        ) : (
          <>
            <div className="table-wrap desktop-table-only">
              <table>
                <thead>
                  <tr><th>Period End</th><th>Prev HWM</th><th>Ending Equity</th><th>Fee</th><th>SHA-256 Hash</th></tr>
                </thead>
                <tbody>
                  {ledger.map((row) => (
                    <tr key={row.id}>
                      <td className="tabular">{row.periodEnd}</td>
                      <td className="tabular">${row.previousHigh.toFixed(2)}</td>
                      <td className="tabular">${row.endingEquity.toFixed(2)}</td>
                      <td className="tabular" style={{ color: 'var(--accent)', fontWeight: 700 }}>${row.fee.toFixed(2)}</td>
                      <td className="font-mono" style={{ fontSize: '0.78rem' }}>{row.entryHash.slice(0, 14)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tx-bento-grid mobile-cards-only">
              {ledger.map((row) => (
                <div key={row.id} className="tx-bento-tile">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong className="tabular">{row.periodEnd}</strong>
                    <span className="badge badge-warning tabular">${row.fee.toFixed(2)}</span>
                  </div>
                  <div className="muted" style={{ fontSize: '0.75rem' }}>
                    HWM ${row.previousHigh.toFixed(0)} → ${row.endingEquity.toFixed(0)}
                  </div>
                  <code className="tabular" style={{ fontSize: '0.7rem' }}>{row.entryHash.slice(0, 12)}…</code>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="bento-card">
        <div className="section-heading" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Privacy &amp; Data Rights</h2>
            <p className="muted">Download a machine-readable export of your account, trades, and ledger history.</p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={exportData}>
            Request Account Data Export
          </button>
        </div>
      </div>

      <ConfirmSheet
        open={confirmCancelOpen}
        title="Cancel Monthly Renewal?"
        description="Your current plan entitlements remain active until the end of this billing period, then safely downgrade to Free (Paper Only)."
        confirmLabel="Confirm Cancellation"
        onCancel={() => setConfirmCancelOpen(false)}
        onConfirm={async () => {
          await cancelSubscription();
          setConfirmCancelOpen(false);
        }}
      />
    </section>
  );
}
