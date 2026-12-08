'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';

interface ExchangeAccount {
  id: string;
  venue: string;
  mode: string;
  label: string;
}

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

  async function loadAccounts() {
    try {
      const data = await apiFetch<{ accounts: ExchangeAccount[] }>('/accounts');
      setAccounts(data.accounts);
    } catch {
      // Unauthenticated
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
        ? {
            result: {
              readOnly: 0,
              permissions: {
                Spot: ['SpotTrade'],
                Wallet: allowWithdraw ? ['Withdraw'] : [],
              },
            },
          }
        : {
            data: [{ perm: allowWithdraw ? 'trade,withdraw' : 'trade' }],
          };
    try {
      await apiFetch('/accounts', {
        method: 'POST',
        body: JSON.stringify({
          venue,
          mode: 'sandbox',
          label,
          ...(venue === 'solana_jupiter'
            ? { publicKey }
            : { apiKey, secret, permissionProbe }),
        }),
      });
      setApiKey('');
      setSecret('');
      setMessage('Exchange connected. Credentials encrypted and never returned.');
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed');
    }
  }

  return (
    <section aria-labelledby="ex-heading">
      <h1 id="ex-heading">Exchange Connection Wizard</h1>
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
          <h2>Step 1: Create Trade-Only API Key</h2>
          <ol>
            <li>Log in to {venue === 'bybit' ? 'Bybit Testnet' : 'OKX Demo'}.</li>
            <li>Enable Spot/Contract Trade permissions only.</li>
            <li>Leave Withdrawals unchecked and add IP whitelisting.</li>
          </ol>
          <form onSubmit={handleConnect}>
            <div className="field">
              <label htmlFor="ex-venue">Exchange</label>
              <select
                id="ex-venue"
                value={venue}
                onChange={(e) =>
                  setVenue(e.target.value as 'bybit' | 'okx' | 'solana_jupiter')
                }
              >
                <option value="bybit">Bybit (Sandbox)</option>
                <option value="okx">OKX (Sandbox)</option>
                <option value="solana_jupiter">Solana · Jupiter DEX (Devnet)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ex-label">Account Label</label>
              <input
                id="ex-label"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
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
                <small style={{ color: 'var(--text-muted)' }}>
                  Mint/Freeze authority, min $25k liquidity, and top-10 holder caps are enforced automatically.
                </small>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="ex-key">API Key</label>
                  <input
                    id="ex-key"
                    required
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ex-secret">API Secret</label>
                  <input
                    id="ex-secret"
                    type="password"
                    required
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>
                    <input
                      type="checkbox"
                      checked={allowWithdraw}
                      onChange={(e) => setAllowWithdraw(e.target.checked)}
                    />{' '}
                    Simulate withdrawal-enabled key (should be rejected)
                  </label>
                </div>
              </>
            )}
            <button type="submit" className="btn btn-primary">
              Validate &amp; Encrypt Key
            </button>
          </form>
        </div>

        <div className="card">
          <h2>Connected Accounts</h2>
          {accounts.length === 0 ? (
            <p>No exchange accounts found. Sign in to view accounts.</p>
          ) : (
            <ul>
              {accounts.map((a) => (
                <li key={a.id}>
                  <strong>{a.label}</strong> — {a.venue} ({a.mode})
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
