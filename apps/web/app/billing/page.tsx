'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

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
  const [plans, setPlans] = useState<PlanDef[]>(FALLBACK_PLANS);
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'NGN'>('USD');
  const [provider, setProvider] = useState<'stripe' | 'paystack'>('stripe');
  const [activePlan, setActivePlan] = useState<string>('free');
  const [ledger, setLedger] = useState<CommissionRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const pRes = await apiFetch<{ plans: PlanDef[] }>('/billing/plans');
        if (pRes.plans?.length) setPlans(pRes.plans);
        const sRes = await apiFetch<{ effectivePlan: string }>('/billing/subscription');
        setActivePlan(sRes.effectivePlan);
        const cRes = await apiFetch<{ ledger: CommissionRow[] }>('/billing/commission-breakdown');
        setLedger(cRes.ledger);
      } catch {
        // Preview mode if not signed in
      }
    })();
  }, []);

  async function subscribe(planId: 'starter' | 'pro' | 'elite') {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ checkout: { externalId: string; amount: number; currency: string } }>(
        '/billing/checkout',
        {
          method: 'POST',
          body: JSON.stringify({ plan: planId, currency, provider }),
        },
      );
      setActivePlan(planId);
      setNotice(
        `Subscribed to ${planId} monthly (${res.checkout.amount} ${res.checkout.currency}/mo via ${provider}).`,
      );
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

  return (
    <section aria-labelledby="billing-heading">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <h1 id="billing-heading" className="font-display" style={{ margin: 0, fontSize: '1.6rem' }}>
            Monthly Subscriptions &amp; HWM Commission
          </h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Active plan: <span className="badge badge-success">{activePlan.toUpperCase()}</span> · Deposit-neutral High-Water-Mark performance fees
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <select
            aria-label="Billing currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'NGN')}
            className="btn"
          >
            <option value="USD">USD ($)</option>
            <option value="EUR">EUR (€)</option>
            <option value="NGN">NGN (₦)</option>
          </select>
          <select
            aria-label="Payment provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as 'stripe' | 'paystack')}
            className="btn"
          >
            <option value="stripe">Stripe (Cards)</option>
            <option value="paystack">Paystack (Local / Cards)</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert" role="status">
          {notice}
        </div>
      )}

      <div className="grid" style={{ marginBottom: '1.25rem' }}>
        {plans.map((p) => (
          <div key={p.id} className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.85rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong className="font-display" style={{ fontSize: '1.1rem' }}>{p.name}</strong>
                {activePlan === p.id && <span className="badge badge-success">Current</span>}
              </div>
              <div className="kpi-value" style={{ marginTop: '0.5rem' }}>
                {p.monthlyPrice[currency].toLocaleString()} {currency}
                <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>/mo</span>
              </div>
              <ul style={{ paddingLeft: '1.1rem', margin: '0.75rem 0 0', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                <li>Max bots: {p.entitlements.maxBots}</li>
                <li>Max exchanges: {p.entitlements.maxExchanges}</li>
                <li>Backtests/day: {p.entitlements.dailyBacktestQuota}</li>
                <li>HWM Commission: {(p.commissionRate * 100).toFixed(0)}% on new profit</li>
              </ul>
            </div>

            {p.id !== 'free' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => subscribe(p.id as 'starter' | 'pro' | 'elite')}
              >
                Subscribe Monthly
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Transparent HWM Commission Breakdown</h2>
          <span className="badge">Deposits &amp; Withdrawals Excluded</span>
        </div>
        {ledger.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', margin: 0 }}>
            No monthly commission entries yet. You are never charged on losses or deposits.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Period End</th>
                  <th>Prev HWM</th>
                  <th>Ending Equity</th>
                  <th>Fee</th>
                  <th>Entry Hash</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((row) => (
                  <tr key={row.id}>
                    <td className="tabular">{row.periodEnd}</td>
                    <td className="tabular">${row.previousHigh.toFixed(2)}</td>
                    <td className="tabular">${row.endingEquity.toFixed(2)}</td>
                    <td className="tabular">${row.fee.toFixed(2)}</td>
                    <td className="font-mono" style={{ fontSize: '0.78rem' }}>{row.entryHash.slice(0, 14)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Privacy &amp; Data Rights</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={exportData}>
            Request Account Data Export
          </button>
        </div>
      </div>
    </section>
  );
}
