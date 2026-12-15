'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { CopyButton } from '../../../components/ui/CopyButton';
import { ArrowUpRightIcon, LockIcon, WalletIcon } from '../../../components/ui/Icons';
import { HowToCard, JourneyStepper } from '../../../components/ui/JourneyGuide';

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
type Balance = { publicKey: string; network: string; solLamports: string };

function toLamports(amount: string): bigint | null {
  if (!/^\d+(\.\d{1,9})?$/.test(amount)) return null;
  const [whole, fraction = ''] = amount.split('.');
  const value = BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, '0'));
  return value > 0n ? value : null;
}

function formatSol(lamports: bigint): string {
  const whole = lamports / 1_000_000_000n;
  const fraction = (lamports % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export default function WalletDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<'deposit' | 'swap' | 'withdraw'>('swap');
  const [balance, setBalance] = useState<Balance | null>(null);
  const [swapInput, setSwapInput] = useState('');
  const [withdrawInput, setWithdrawInput] = useState('');
  const [destination, setDestination] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [totp, setTotp] = useState('');
  const [review, setReview] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const swapAtomic = toLamports(swapInput);
  const fee = swapAtomic === null ? 0n : swapAtomic / 100n;
  const swapNet = swapAtomic === null ? 0n : swapAtomic - fee;
  const withdrawAtomic = toLamports(withdrawInput);

  async function refresh() {
    try {
      setBalance(await apiFetch<Balance>(`/solana/wallets/${id}/balance`));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to load wallet balance.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [id]);

  function applyPercent(pct: number) {
    if (!balance) return;
    const total = BigInt(balance.solLamports);
    const chosen = (total * BigInt(pct)) / 100n;
    setSwapInput(formatSol(chosen));
    setReview(false);
  }

  async function swap() {
    if (swapAtomic === null) return;
    setBusy(true);
    setStatus('Submitting swap…');
    try {
      await apiFetch('/solana/swaps', {
        method: 'POST',
        body: JSON.stringify({
          accountId: id,
          inputMint: SOL,
          outputMint: USDC,
          amountAtomic: swapAtomic.toString(),
          slippageBps: 150,
          idempotencyKey: `web-${crypto.randomUUID()}`,
        }),
      });
      setReview(false);
      setSwapInput('');
      setStatus('Swap submitted. Review wallet activity for its final status.');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Swap submission failed.');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (withdrawAtomic === null) return;
    setBusy(true);
    setStatus('Submitting withdrawal…');
    try {
      await apiFetch('/solana/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          accountId: id,
          destination,
          destinationConfirmation: confirmation,
          amountLamports: withdrawAtomic.toString(),
          totpCode: totp,
          idempotencyKey: `web-${crypto.randomUUID()}`,
        }),
      });
      setWithdrawInput('');
      setTotp('');
      setStatus('Withdrawal submitted. Review wallet activity for its final status.');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Withdrawal submission failed.');
    } finally {
      setBusy(false);
    }
  }

  const addressesMatch = destination.length >= 32 && destination === confirmation;

  return (
    <section className="page-shell" aria-labelledby="wallet-detail-heading" style={{ maxWidth: 820, margin: '0 auto' }}>
      <JourneyStepper activeStep={2} />
      <div className="page-header">
        <div>
          <p className="eyebrow">Managed Solana Wallet</p>
          <h1 id="wallet-detail-heading">Wallet Overview</h1>
          <p className="muted">{balance ? `Network: ${balance.network}` : loading ? 'Loading wallet…' : `Wallet ID: ${id}`}</p>
        </div>
        <Link href="/wallets" className="btn btn-secondary">← Back to Wallets</Link>
      </div>

      {status && <div className="notice" role="status"><span>{status}</span></div>}

      {/* Hero Balance Card */}
      <div className="bento-card-yellow">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <div>
            <p className="eyebrow">Available Balance</p>
            <div className="balance-figure" style={{ color: '#090a0c', margin: '0.2rem 0' }}>
              {balance ? formatSol(BigInt(balance.solLamports)) : '—'} <span style={{ fontSize: '1.2rem' }}>SOL</span>
            </div>
            {balance?.publicKey && (
              <code className="tabular" style={{ fontSize: '0.78rem', color: 'rgba(9,10,12,0.78)' }}>
                {balance.publicKey.slice(0, 10)}…{balance.publicKey.slice(-8)}
              </code>
            )}
          </div>
          {balance?.publicKey && (
            <CopyButton
              value={balance.publicKey}
              label="Copy Address"
              className="btn"
            />
          )}
        </div>
      </div>

      {/* 3-Tab Segmented Mobile Action Card */}
      <div className="bento-card">
        <div className="section-heading">
          <div className="pill-tabs" role="tablist" aria-label="Wallet action">
            {(['deposit', 'swap', 'withdraw'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                className={`pill-tab${tab === t ? ' active' : ''}`}
                style={{ textTransform: 'capitalize' }}
                onClick={() => setTab(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <Link href="/wallets/transactions" className="link" style={{ fontSize: '0.82rem' }}>
            Activity <ArrowUpRightIcon size={13} />
          </Link>
        </div>

        {tab === 'deposit' && (
          <div style={{ display: 'grid', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <WalletIcon size={20} style={{ color: 'var(--accent)' }} />
              <h2 className="card-title">Deposit SOL</h2>
            </div>
            <p className="muted">
              Send SOL or supported SPL tokens to your dedicated managed wallet address below.
            </p>
            <div className="notice" style={{ marginBottom: 0 }}>
              <code className="tabular" style={{ overflowWrap: 'anywhere', fontWeight: 600 }}>
                {balance?.publicKey ?? 'Address unavailable until wallet loads'}
              </code>
              {balance?.publicKey && <CopyButton value={balance.publicKey} label="Copy" />}
            </div>
            <HowToCard
              title="Funding checklist"
              steps={[
                'Verify the network above (Devnet for practice, Mainnet for real SOL).',
                'Send SOL to the address above and wait ~5 seconds for confirmation.',
                'Keep at least 0.01 SOL reserved for gas, then launch your Solana bot or copy trader.',
              ]}
            />
            <div className="button-row" style={{ marginBottom: 0 }}>
              <Link href="/strategies?market=solana" className="btn btn-primary">Start Solana Bot →</Link>
              <Link href="/strategies?mode=copy" className="btn btn-secondary">Set Up Copy Trading →</Link>
            </div>
          </div>
        )}

        {tab === 'swap' && (
          <div>
            <h2 className="card-title" style={{ marginBottom: '0.35rem' }}>Swap SOL → USDC (Jupiter)</h2>
            <p className="muted" style={{ marginBottom: '0.85rem' }}>
              Routed via Jupiter v6 with 1.5% max slippage and 1% Plexi platform fee.
            </p>
            <div className="field">
              <label htmlFor="swap-amount">Amount to spend (SOL)</label>
              <input
                id="swap-amount"
                value={swapInput}
                onChange={(e) => { setSwapInput(e.target.value); setReview(false); }}
                inputMode="decimal"
                placeholder="0.25"
              />
            </div>
            <div className="chip-row" style={{ marginBottom: '0.85rem' }}>
              {[25, 50, 75].map((pct) => (
                <button key={pct} type="button" className="chip" disabled={!balance} onClick={() => applyPercent(pct)}>
                  {pct}%
                </button>
              ))}
            </div>
            <div className="fee-breakdown">
              <span className="muted">Requested</span><strong className="tabular">{swapInput || '0'} SOL</strong>
              <span className="muted">Plexi fee (1%)</span><strong className="tabular">{formatSol(fee)} SOL</strong>
              <span className="muted">Swap input</span><strong className="tabular" style={{ color: 'var(--accent)' }}>{formatSol(swapNet)} SOL</strong>
            </div>

            {!review ? (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={busy || swapAtomic === null || !balance}
                onClick={() => setReview(true)}
              >
                Review Swap
              </button>
            ) : (
              <div className="notice" style={{ flexDirection: 'column', alignItems: 'stretch', marginBottom: 0 }}>
                <strong>Confirm Swap Execution</strong>
                <p className="muted">
                  Spend {formatSol(swapAtomic ?? 0n)} SOL on {balance?.network}. Plexi fee: {formatSol(fee)} SOL. Network &amp; Jupiter fees are separate.
                </p>
                <div className="button-row" style={{ marginBottom: 0 }}>
                  <button type="button" className="btn btn-secondary" style={{ flex: 1 }} disabled={busy} onClick={() => setReview(false)}>Cancel</button>
                  <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={() => void swap()}>Submit Swap</button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'withdraw' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginBottom: '0.35rem' }}>
              <LockIcon size={18} style={{ color: 'var(--accent)' }} />
              <h2 className="card-title">Withdraw SOL (2FA Protected)</h2>
            </div>
            <p className="muted" style={{ marginBottom: '0.9rem' }}>
              Enter the destination address twice and confirm with your 6-digit authenticator code.
            </p>
            <div className="field">
              <label htmlFor="wd-amount">Amount (SOL)</label>
              <input id="wd-amount" value={withdrawInput} onChange={(e) => setWithdrawInput(e.target.value)} inputMode="decimal" placeholder="0.5" />
            </div>
            <div className="field">
              <label htmlFor="wd-dest">Destination Solana Address</label>
              <input id="wd-dest" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Base58 address" />
            </div>
            <div className="field">
              <label htmlFor="wd-confirm">
                Re-enter Destination {confirmation && (addressesMatch ? '· ✓ Matches' : '· Does not match')}
              </label>
              <input id="wd-confirm" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} placeholder="Same Solana address" />
            </div>
            <div className="field">
              <label htmlFor="wd-totp">6-Digit 2FA Code</label>
              <input id="wd-totp" value={totp} onChange={(e) => setTotp(e.target.value)} inputMode="numeric" maxLength={6} placeholder="000000" />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={busy || withdrawAtomic === null || !balance || !addressesMatch || !/^\d{6}$/.test(totp)}
              onClick={() => void withdraw()}
            >
              Submit Withdrawal
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
