'use client';

import Link from 'next/link';
import { ShieldIcon } from '../../components/ui/Icons';

const RESTRICTED_REGIONS = ['KP', 'IR', 'SY', 'CU'];

export default function LegalPage() {
  return (
    <section className="page-shell" aria-labelledby="legal-heading" style={{ maxWidth: 920, margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <p className="eyebrow">Compliance &amp; Governance</p>
          <h1 id="legal-heading">Legal, Risk Disclosure &amp; Privacy</h1>
          <p className="muted">Non-custodial software terms, automated trading disclosures, and regional controls.</p>
        </div>
        <span className="badge badge-warning"><ShieldIcon size={13} /> Document v2026-01</span>
      </div>

      <div className="notice" role="note">
        <span><strong>[PLACEHOLDER — REQUIRES LEGAL REVIEW]</strong> Consult qualified legal counsel before public launch.</span>
        <Link href="/onboarding?step=disclosure" className="btn btn-secondary" style={{ minHeight: '2.1rem' }}>
          Review Disclosure
        </Link>
      </div>

      <div className="grid">
        <article className="bento-card">
          <p className="eyebrow">01 · Software Terms</p>
          <h2 className="card-title" style={{ margin: '0.2rem 0 0.55rem' }}>Terms of Service</h2>
          <p className="muted">
            Plexi Bot provides non-custodial algorithmic execution, hard risk-gate management, and research software. Users retain full custody of funds on third-party exchanges and Solana wallets.
          </p>
        </article>

        <article className="bento-card">
          <p className="eyebrow">02 · Market Risk</p>
          <h2 className="card-title" style={{ margin: '0.2rem 0 0.55rem' }}>Risk Disclosure</h2>
          <p className="muted">
            Trading digital assets, memecoins, forex, and leveraged derivatives involves substantial risk of loss. Simulated or backtested performance does not guarantee future results.
          </p>
        </article>

        <article className="bento-card">
          <p className="eyebrow">03 · Geo-Compliance</p>
          <h2 className="card-title" style={{ margin: '0.2rem 0 0.55rem' }}>Restricted Jurisdictions</h2>
          <p className="muted" style={{ marginBottom: '0.75rem' }}>
            Live billing and automated execution are blocked server-side for sanctioned regions:
          </p>
          <div className="chip-row">
            {RESTRICTED_REGIONS.map((code) => (
              <span key={code} className="badge badge-danger">{code}</span>
            ))}
          </div>
        </article>
      </div>

      <div className="bento-card">
        <div className="section-heading" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Data Subject Rights (GDPR / Export)</h2>
            <p className="muted">Request an encrypted export of your profile, trades, and commission ledger at any time.</p>
          </div>
          <Link href="/billing" className="btn btn-primary">Open Data Export →</Link>
        </div>
      </div>
    </section>
  );
}
