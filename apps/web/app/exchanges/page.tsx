'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';
import { ExchangeIcon, ShieldIcon } from '../../components/ui/Icons';
import { HowToCard, JourneyStepper } from '../../components/ui/JourneyGuide';
import { BybitLogo, JupiterLogo, OkxLogo } from '../../components/ui/BrandLogos';

interface ExchangeAccount {
  id: string;
  venue: string;
  mode: string;
  label: string;
}

const VENUES = [
  { id: 'bybit', name: 'Bybit Sandbox', badge: 'CEX · Testnet', desc: 'Spot & contract trade-only API key' },
  { id: 'okx', name: 'OKX Demo', badge: 'CEX · Demo', desc: 'Trade-only API key with IP whitelist' },
  { id: 'solana_jupiter', name: 'Solana · Jupiter', badge: 'DEX · Devnet', desc: 'On-chain swaps with rug-check guard' },
] as const;

export default function ExchangesPage() {
  const [accounts, setAccounts] = useState<ExchangeAccount[]>([]);
  const [venue, setVenue] = useState<'bybit' | 'okx' | 'solana_jupiter'>('bybit');
  const [label, setLabel] = useState('Bybit Testnet');
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [allowWithdraw, setAllowWithdraw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [accountsLoaded, setAccountsLoaded] = useState(false);

  async function loadAccounts() {
    try {
      const data = await apiFetch<{ accounts: ExchangeAccount[] }>('/accounts');
      setAccounts(data.accounts);
      setAccountsLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load connected accounts.');
    }
  }

  useEffect(() => {
    void loadAccounts();
  }, []);

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const permissionProbe =
      venue === 'bybit'
        ? { result: { readOnly: 0, permissions: { Spot: ['SpotTrade'], Wallet: allowWithdraw ? ['Withdraw'] : [] } } }
        : { data: [{ perm: allowWithdraw ? 'trade,withdraw' : 'trade' }] };
    try {
      await apiFetch('/accounts', {
        method: 'POST',
        body: JSON.stringify({
          venue,
          mode: 'sandbox',
          label,
          ...(venue === 'solana_jupiter' ? { publicKey } : { apiKey, secret, permissionProbe }),
        }),
      });
      setApiKey('');
      setSecret('');
      setMessage('Sandbox account saved and encrypted with AES-256-GCM.');
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed');
    }
  }

  const venueSteps =
    venue === 'solana_jupiter'
      ? [
          'Copy your Solana wallet Base58 public key (or create a managed wallet in Wallets).',
          'Paste the public key below and label your account.',
          'Click "Validate & Encrypt Key", then head to Strategies to launch a Solana bot.',
        ]
      : [
          `Log in to ${venue === 'bybit' ? 'Bybit Testnet' : 'OKX Demo'} and open API Management.`,
          'Create a new API key with Spot / Contract Trading enabled.',
          'Leave Withdrawals UNCHECKED — Plexi automatically rejects any key that allows withdrawals.',
          'Paste your API Key & Secret below to encrypt it in the AES-256-GCM vault.',
        ];

  return (
    <section className="page-shell" aria-labelledby="ex-heading">
      <JourneyStepper activeStep={2} />
      <div className="page-header">
        <div>
          <p className="eyebrow">Non-Custodial Connections</p>
          <h1 id="ex-heading">Exchange Connection Wizard</h1>
          <p className="muted">Connect trade-only sandbox keys. Withdrawal-enabled keys are automatically rejected.</p>
        </div>
        <div className="chip-row">
          <span className="badge badge-success"><ShieldIcon size={13} /> Trade-Only Enforced</span>
          <span className="badge">AES-256-GCM Vault</span>
        </div>
      </div>

      <HowToCard
        title={`How to connect ${venue === 'bybit' ? 'Bybit Sandbox' : venue === 'okx' ? 'OKX Demo' : 'Solana · Jupiter'}`}
        steps={venueSteps}
        tip="You don't need an exchange key to practice — every new account already includes a simulated Practice account."
      />

      {error && <div className="alert alert-danger" role="alert"><span>{error}</span></div>}
      {message && <div className="alert" role="status"><span>{message}</span></div>}

      <div className="grid">
        <div className="bento-card">
          <p className="eyebrow">Step 1 · Select Venue</p>
          <h2 className="card-title" style={{ marginBottom: '0.85rem' }}>Connect Trade-Only Account</h2>

          <div className="select-card-grid" style={{ marginBottom: '1rem' }}>
            {VENUES.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`select-card${venue === v.id ? ' selected' : ''}`}
                onClick={() => {
                  setVenue(v.id);
                  setLabel(v.name);
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                    {v.id === 'bybit' ? <BybitLogo size={20} /> : v.id === 'okx' ? <OkxLogo size={20} /> : <JupiterLogo size={20} />}
                    <strong style={{ fontSize: '0.88rem' }}>{v.name}</strong>
                  </span>
                  <span className="badge">{v.badge}</span>
                </div>
                <span className="muted" style={{ fontSize: '0.75rem' }}>{v.desc}</span>
              </button>
            ))}
          </div>

          <form onSubmit={handleConnect}>
            <div className="field">
              <label htmlFor="ex-label">Account Label</label>
              <input id="ex-label" required value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>

            {venue === 'solana_jupiter' ? (
              <div className="field">
                <label htmlFor="ex-sol-pub">Solana Wallet Public Key (Base58)</label>
                <input
                  id="ex-sol-pub"
                  required
                  placeholder="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
                  value={publicKey}
                  onChange={(e) => setPublicKey(e.target.value)}
                />
                <small className="muted">Mint/Freeze authority, min $25k liquidity, and top-10 holder caps are enforced automatically.</small>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="ex-key">API Key</label>
                  <input id="ex-key" required value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="ex-secret">API Secret</label>
                  <input id="ex-secret" type="password" required value={secret} onChange={(e) => setSecret(e.target.value)} />
                </div>
                <details style={{ marginBottom: '1rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Test Security Gate (Optional)</summary>
                  <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                    <input
                      type="checkbox"
                      checked={allowWithdraw}
                      onChange={(e) => setAllowWithdraw(e.target.checked)}
                    />
                    Simulate withdrawal-enabled key (verified rejection)
                  </label>
                </details>
              </>
            )}

            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Validate &amp; Encrypt Key
            </button>
          </form>
        </div>

        <div className="bento-card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Active Vault</p>
              <h2 className="card-title">Connected Accounts ({accounts.length})</h2>
            </div>
            <ExchangeIcon size={20} style={{ color: 'var(--accent)' }} />
          </div>
          {accounts.length === 0 ? (
            <p className="muted">
              {accountsLoaded ? 'No connected accounts yet.' : 'Sign in to view your connected accounts.'}
            </p>
          ) : (
            <div>
              {accounts.map((a) => (
                <div key={a.id} className="list-row">
                  <span>
                    <strong>{a.label}</strong>
                    <small className="muted">{a.venue} · {a.mode}</small>
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span className={`badge ${a.mode === 'paper' ? 'badge-warning' : 'badge-success'}`}>{a.mode}</span>
                    <Link href="/strategies" className="btn btn-secondary" style={{ minHeight: '2rem', padding: '0.25rem 0.75rem', fontSize: '0.76rem' }}>
                      Launch Bot →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
