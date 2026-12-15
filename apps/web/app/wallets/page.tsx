'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { MiniSparkline } from '../../components/ui/Charts';
import { ArrowUpRightIcon, WalletIcon } from '../../components/ui/Icons';
import { HowToCard, JourneyStepper } from '../../components/ui/JourneyGuide';
import { CoinbaseWalletLogo, PhantomLogo, SolanaLogo, TrustWalletLogo } from '../../components/ui/BrandLogos';

type Wallet = { id: string; label: string; publicKey?: string; venue: string; mode: string };
type Tx = { id: string; kind: string; status: string; amountAtomic: string; signature?: string | null; createdAt: string };
type CopyBot = { id: string; followedWallet: string; status: 'active' | 'paused'; maxPerTrade: number; maxDaily: number };
type SolanaProvider = { connect: () => Promise<{ publicKey?: { toBase58?: () => string } } | void>; disconnect?: () => Promise<void>; publicKey?: { toBase58?: () => string } };
declare global {
  interface Window {
    solana?: SolanaProvider & { isPhantom?: boolean };
    trustwallet?: { solana?: SolanaProvider };
    coinbaseWalletExtension?: { solana?: SolanaProvider };
  }
}

export default function WalletsPage() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<Tx[]>([]);
  const [copyBots, setCopyBots] = useState<CopyBot[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [externalAddress, setExternalAddress] = useState('');
  const [externalWallet, setExternalWallet] = useState('');

  function providers() {
    return [
      { name: 'Phantom', provider: window.solana?.isPhantom ? window.solana : undefined },
      { name: 'Trust Wallet', provider: window.trustwallet?.solana },
      { name: 'Coinbase Wallet', provider: window.coinbaseWalletExtension?.solana },
      { name: 'Solana wallet', provider: window.solana },
    ].filter((x, i, all) => x.provider && all.findIndex((y) => y.provider === x.provider) === i) as Array<{
      name: string;
      provider: SolanaProvider;
    }>;
  }

  async function connectExternal(name: string) {
    const match = providers().find((x) => x.name === name);
    if (!match) return setMessage(`${name} was not detected. Install the wallet extension and try again.`);
    try {
      const result = await match.provider.connect();
      const key = result?.publicKey ?? match.provider.publicKey;
      const address = key?.toBase58?.();
      if (!address) throw new Error('Wallet did not return a public address');
      setExternalWallet(name);
      setExternalAddress(address);
      setMessage(`${name} address detected in this browser session.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `${name} connection failed`);
    }
  }

  async function load() {
    setLoading(true);
    try {
      const [accounts, txs, copies] = await Promise.all([
        apiFetch<{ accounts: Wallet[] }>('/accounts'),
        apiFetch<{ transactions: Tx[] }>('/solana/transactions'),
        apiFetch<{ copyTrades: CopyBot[] }>('/solana/copy-trades').catch(() => ({ copyTrades: [] })),
      ]);
      setWallets(accounts.accounts.filter((x) => x.venue === 'solana_jupiter'));
      setTransactions(txs.transactions);
      setCopyBots(copies.copyTrades);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to load wallets');
    } finally {
      setLoading(false);
    }
  }

  async function createWallet() {
    setMessage('Creating your managed wallet…');
    try {
      await apiFetch('/solana/wallets', { method: 'POST', body: JSON.stringify({}) });
      await load();
      setMessage('Wallet ready. Deposit SOL or a supported token to begin.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Wallet creation failed');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="page-shell" aria-labelledby="wallets-heading">
      <JourneyStepper activeStep={2} />
      <div className="page-header">
        <div>
          <p className="eyebrow">Solana Custody &amp; Funding</p>
          <h1 id="wallets-heading">Wallets &amp; Funding</h1>
          <p className="muted">Create a managed wallet, fund it with SOL, and launch Solana bots or copy trading.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={createWallet}>
          <WalletIcon size={16} />
          <span>Create Managed Wallet</span>
        </button>
      </div>

      <HowToCard
        title="How to fund your Solana wallet (3 steps)"
        steps={[
          'Click "Create Managed Wallet" above to generate your dedicated Solana address.',
          'Open your wallet, copy its address, and send SOL from Phantom, Coinbase, or any exchange.',
          'Once funded, click "Start Solana Bot" or "Set Up Copy Trading" below to begin.',
        ]}
        tip="Always leave at least 0.01 SOL in your wallet to cover Solana network fees."
      />

      {wallets.length > 0 && (
        <div className="notice" role="status" style={{ marginBottom: 0 }}>
          <span><strong>Wallet ready!</strong> Next step: launch a Solana strategy or set up a Copy Trading Bot.</span>
          <div className="button-row" style={{ marginBottom: 0 }}>
            <Link href="/strategies?market=solana" className="btn btn-primary" style={{ minHeight: '2.1rem' }}>
              Start Solana Bot →
            </Link>
            <Link href="/strategies?mode=copy" className="btn btn-secondary" style={{ minHeight: '2.1rem' }}>
              Copy Trading Bot →
            </Link>
          </div>
        </div>
      )}

      {message && (
        <div className="notice" role="status">
          <span>{message}</span>
        </div>
      )}

      <div className="grid">
        <article className="bento-card-yellow">
          <p className="eyebrow">Managed Solana Wallets</p>
          <h2 className="card-title" style={{ color: '#090a0c', marginBottom: '0.75rem' }}>
            {wallets.length} Active {wallets.length === 1 ? 'Wallet' : 'Wallets'}
          </h2>
          {loading ? (
            <p className="muted">Loading wallets…</p>
          ) : wallets.length === 0 ? (
            <>
              <p style={{ margin: '0 0 0.9rem', fontSize: '0.86rem', color: 'rgba(9,10,12,0.78)' }}>
                You do not have a managed Solana wallet yet.
              </p>
              <button
                type="button"
                className="btn"
                style={{ background: '#0b0c0e', color: '#f4df56', borderColor: 'transparent' }}
                onClick={createWallet}
              >
                Create your first wallet
              </button>
            </>
          ) : (
            wallets.map((wallet) => (
              <div key={wallet.id} className="portfolio-yellow-row">
                <div style={{ minWidth: 0 }}>
                  <strong style={{ color: '#090a0c', display: 'block' }}>{wallet.label}</strong>
                  <span style={{ fontSize: '0.75rem', color: 'rgba(9,10,12,0.72)' }}>
                    {wallet.publicKey ? `${wallet.publicKey.slice(0, 6)}…${wallet.publicKey.slice(-6)}` : 'Pending address'} · {wallet.mode}
                  </span>
                </div>
                <Link
                  className="btn"
                  style={{ background: '#0b0c0e', color: '#f4df56', borderColor: 'transparent', minHeight: '2.1rem', padding: '0.3rem 0.85rem' }}
                  href={`/wallets/${wallet.id}`}
                >
                  Open
                </Link>
              </div>
            ))
          )}
        </article>

        <article className="bento-card">
          <h2 className="card-title" style={{ marginBottom: '0.4rem' }}>Connect External Wallet</h2>
          <p className="muted" style={{ marginBottom: '0.9rem' }}>
            Detect Phantom, Trust Wallet, or Coinbase Wallet in this browser, then open any managed wallet to fund it in 1 click.
          </p>
          <div className="button-row" style={{ marginBottom: externalAddress ? '0.8rem' : 0 }}>
            <button type="button" className="btn btn-secondary" onClick={() => void connectExternal('Phantom')}>
              <PhantomLogo size={18} />
              <span>Phantom</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void connectExternal('Trust Wallet')}>
              <TrustWalletLogo size={18} />
              <span>Trust Wallet</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void connectExternal('Coinbase Wallet')}>
              <CoinbaseWalletLogo size={18} />
              <span>Coinbase Wallet</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void connectExternal('Solana wallet')}>
              <SolanaLogo size={18} />
              <span>Other Solana</span>
            </button>
          </div>
          {externalAddress && (
            <div className="notice" role="status" style={{ marginBottom: 0 }}>
              <span><strong>{externalWallet}</strong>: <code className="tabular">{externalAddress.slice(0, 10)}…{externalAddress.slice(-6)}</code></span>
            </div>
          )}
        </article>

        <article className="bento-card">
          <div className="card-header" style={{ marginBottom: '0.5rem' }}>
            <h2 className="card-title">Copy Trading Bots ({copyBots.length})</h2>
            <Link href="/strategies?mode=copy" className="link" style={{ fontSize: '0.8rem' }}>Manage →</Link>
          </div>
          {copyBots.length === 0 ? (
            <>
              <div className="list-row"><span>Deposit</span><span className="muted">Dedicated SOL address</span></div>
              <div className="list-row"><span>Swap</span><span className="muted">Jupiter v6 · 1% fee</span></div>
              <div className="list-row"><span>Withdraw</span><span className="muted">2FA + destination guard</span></div>
              <div className="list-row">
                <span>Copy Trade</span>
                <Link href="/strategies?mode=copy" className="link">Create bot →</Link>
              </div>
            </>
          ) : (
            copyBots.slice(0, 4).map((b) => (
              <div key={b.id} className="list-row">
                <span>
                  <strong className="tabular">{b.followedWallet.slice(0, 6)}…{b.followedWallet.slice(-4)}</strong>
                  <small className="muted">${b.maxPerTrade}/trade · ${b.maxDaily}/day</small>
                </span>
                <span className={`badge ${b.status === 'active' ? 'badge-success' : 'badge-warning'}`}>
                  {b.status}
                </span>
              </div>
            ))
          )}
        </article>
      </div>

      {/* 2-Column Bento Transactions History (Image 1 Left Mobile Screen) */}
      <article className="bento-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">On-Chain Feed</p>
            <h2 className="card-title">Transactions History</h2>
          </div>
          <Link href="/wallets/transactions" className="btn btn-secondary" style={{ minHeight: '2.1rem' }}>
            View All <ArrowUpRightIcon size={14} />
          </Link>
        </div>

        {transactions.length === 0 ? (
          <p className="muted">No wallet transactions yet. Your first swap or withdrawal will appear here.</p>
        ) : (
          <div className="tx-bento-grid">
            {transactions.slice(0, 8).map((tx, idx) => (
              <div key={tx.id} className="tx-bento-tile">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <strong style={{ textTransform: 'capitalize', fontSize: '0.88rem' }}>{tx.kind}</strong>
                  <span
                    className={`badge ${
                      tx.status === 'confirmed' ? 'badge-success' : tx.status === 'failed' ? 'badge-danger' : 'badge-warning'
                    }`}
                  >
                    {tx.status}
                  </span>
                </div>
                <div className="tabular" style={{ fontSize: '1.02rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {tx.amountAtomic}
                </div>
                <MiniSparkline
                  values={[1, 1.03 + (idx % 3) * 0.02, 0.99, 1.05, 1.08]}
                  color={tx.status === 'confirmed' ? '#2EE59D' : tx.status === 'failed' ? '#FF6B4A' : '#F4DF56'}
                  height={28}
                />
                <small className="muted" style={{ fontSize: '0.7rem' }}>
                  {new Date(tx.createdAt).toLocaleDateString()}
                </small>
              </div>
            ))}
          </div>
        )}
      </article>
    </section>
  );
}
