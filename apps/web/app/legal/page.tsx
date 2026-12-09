'use client';

export default function LegalPage() {
  return (
    <section aria-labelledby="legal-heading">
      <h1 id="legal-heading" className="font-display" style={{ fontSize: '1.6rem' }}>
        Legal, Risk Disclosure &amp; Compliance
      </h1>
      <div className="alert" role="note">
        <strong>[PLACEHOLDER — REQUIRES LEGAL REVIEW]</strong> Document version{' '}
        <code>2026-01</code>. Consult qualified legal counsel before public launch.
      </div>

      <div className="grid">
        <div className="card">
          <h2 className="card-title">Terms of Service</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Plexi Bot provides non-custodial algorithmic execution, risk
            management, and research software. Users retain full custody of funds
            on third-party exchanges and Solana wallets.
          </p>
        </div>

        <div className="card">
          <h2 className="card-title">Risk Disclosure</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Trading digital assets, memecoins, and leveraged derivatives involves
            substantial risk of loss. Simulated or backtested performance does
            not guarantee future results.
          </p>
        </div>

        <div className="card">
          <h2 className="card-title">Restricted Jurisdictions</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Access to live billing and automated execution is blocked for
            sanctioned regions (<code>KP</code>, <code>IR</code>, <code>SY</code>,{' '}
            <code>CU</code>) enforced server-side.
          </p>
        </div>
      </div>
    </section>
  );
}
