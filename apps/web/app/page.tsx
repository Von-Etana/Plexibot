'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

const SHOWCASE_TABS = [
  {
    id: 'simple',
    title: 'Simple',
    bg: 'var(--ctrl-sky)',
    subtitle: 'Paper-first onboarding in 90 seconds',
    calloutTitle: 'Start in Paper Mode with zero capital at risk.',
    calloutBody:
      'Complete the 5-question risk quiz, pick Conservative, Balanced, or Aggressive limits, and run deterministic strategies on recorded or live sandbox candles before unlocking live venues.',
    metricLabel: 'Paper Portfolio',
    metricValue: '$48,708.09',
    metricDelta: '+14.28% (30d)',
    highlight: 'Donchian 20 · BTC/USD · 1R Partial Taken, Stop at Breakeven',
  },
  {
    id: 'protected',
    title: 'Protected',
    bg: 'var(--ctrl-lemon)',
    subtitle: 'Hard deterministic risk engine & kill switches',
    calloutTitle: 'Every signal passes a fail-closed Risk Engine.',
    calloutBody:
      'Position sizing respects exchange step size and min notional. Daily loss caps, max open trades, correlation caps, stale-quote circuit breakers, and instant Telegram /closeall 2FA keep exposure bounded.',
    metricLabel: 'Risk Engine Status',
    metricValue: '100% Gated',
    metricDelta: '0 Violations',
    highlight: 'Daily Cap: 3.0% · Risk/Trade: 1.0% · Kill Switch: Armed',
  },
  {
    id: 'multivenue',
    title: 'Multi-Venue',
    bg: 'var(--ctrl-pink)',
    subtitle: 'Bybit, OKX, and Paper Broker under one roof',
    calloutTitle: 'Trade-only API keys. Withdrawals rejected on connect.',
    calloutBody:
      'Every credential is verified against exchange permission endpoints, encrypted with a per-account AES-256-GCM data key, and never returned to the browser. Reconciliation runs every 60 seconds.',
    metricLabel: 'Connected Venues',
    metricValue: 'Bybit · OKX',
    metricDelta: 'Reconciled 12s ago',
    highlight: 'Withdrawal Permission: Blocked · Clock Skew: 18ms',
  },
] as const;

const MARKETS = [
  { name: 'Bybit Spot & Perps', pair: 'BTC/USD', change: '+2.84%', dot: '#9dc4f5' },
  { name: 'OKX Demo & Live', pair: 'ETH/USD', change: '+1.92%', dot: '#fbe74e' },
  { name: 'Paper Broker Engine', pair: 'SOL/USD', change: '+5.14%', dot: '#ffcadc' },
  { name: 'Donchian Breakout', pair: 'AVAX/USD', change: '+3.10%', dot: '#05c92f' },
  { name: 'EMA Trend Following', pair: 'ARB/USD', change: '+3.21%', dot: '#9dc4f5' },
  { name: 'Capped Grid / DCA', pair: 'OP/USD', change: '+1.45%', dot: '#fbe74e' },
  { name: 'Z-Score Mean Reversion', pair: 'SUI/USD', change: '+6.08%', dot: '#ffcadc' },
  { name: 'Walk-Forward Backtest', pair: 'LINK/USD', change: '+1.12%', dot: '#05c92f' },
];

const FAQS = [
  {
    q: 'Does Plexi Bot ever have custody of my funds or withdrawal rights?',
    a: 'No. Plexi Bot only accepts trade-only API keys and verifies permissions directly with Bybit or OKX before saving. Any key with withdrawal permission enabled is rejected immediately.',
  },
  {
    q: 'How does the trade management module protect open positions?',
    a: 'Every entry includes a hard ATR-based stop loss. At +1R, the engine takes a deterministic partial profit once (idempotent across restarts), moves the stop to breakeven, and trails only after breakeven is secured.',
  },
  {
    q: 'Can I test strategies before risking real capital?',
    a: 'Yes. All accounts start in Paper Mode by default with simulated fees, slippage, and full equity curves. Live/sandbox execution unlocks only after completing paper trading, accepting risk disclosures, and enabling TOTP 2FA.',
  },
  {
    q: 'Can I pause or close everything from Telegram?',
    a: 'Yes. Link your account using a one-time code from the web app (never paste API keys in chat) to receive real-time alerts and run /status, /positions, /pnl, /pause, /resume, and 2FA-protected /closeall.',
  },
];

export default function MarketingHomePage() {
  const [navHidden, setNavHidden] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('simple');
  const [query, setQuery] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [newsletter, setNewsletter] = useState('');
  const [subscribed, setSubscribed] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setNavHidden(y > 140 && y > lastY);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const currentTab =
    SHOWCASE_TABS.find((t) => t.id === activeTab) ?? SHOWCASE_TABS[0];

  const filteredMarkets = MARKETS.filter(
    (m) =>
      !query.trim() ||
      m.name.toLowerCase().includes(query.toLowerCase()) ||
      m.pair.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="mkt-page">
      {/* Ctrl.xyz 3-Zone Floating Header */}
      <header className="mkt-header">
        <Link href="/" className="mkt-brand">
          <span className="mkt-logo-mark" aria-hidden="true">
            P
          </span>
          <span>Plexi Bot</span>
        </Link>

        <nav
          className={`mkt-pill-nav ${navHidden ? 'is-hidden' : ''}`}
          aria-label="Primary marketing navigation"
        >
          <a href="#showcase" className="mkt-pill-link">
            Platform
          </a>
          <span className="mkt-pill-sep" aria-hidden="true" />
          <a href="#markets" className="mkt-pill-link">
            Markets
          </a>
          <span className="mkt-pill-sep" aria-hidden="true" />
          <a href="#security" className="mkt-pill-link">
            Security
          </a>
          <span className="mkt-pill-sep" aria-hidden="true" />
          <Link href="/admin" className="mkt-pill-link">
            Admin Console
          </Link>
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <Link href="/dashboard" className="btn-ctrl">
            <span>Launch Terminal</span>
          </Link>
        </div>
      </header>

      <main id="main-content">
        {/* 1. HERO */}
        <section className="mkt-hero">
          <svg
            viewBox="0 0 96 96"
            aria-hidden="true"
            className="mkt-sticker"
            style={{ top: '18%', left: '8%', animationDelay: '0s' }}
          >
            <rect x="8" y="8" width="80" height="80" rx="24" fill="#9dc4f5" stroke="#0f0f0f" strokeWidth="4" />
            <path d="M26 60 L42 44 L54 54 L70 34" fill="none" stroke="#0f0f0f" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <svg
            viewBox="0 0 96 96"
            aria-hidden="true"
            className="mkt-sticker"
            style={{ top: '22%', right: '9%', animationDelay: '0.8s' }}
          >
            <circle cx="48" cy="48" r="38" fill="#fbe74e" stroke="#0f0f0f" strokeWidth="4" />
            <path d="M52 24 L34 52 H48 L44 72 L62 44 H48 Z" fill="#05c92f" stroke="#0f0f0f" strokeWidth="3" strokeLinejoin="round" />
          </svg>
          <svg
            viewBox="0 0 96 96"
            aria-hidden="true"
            className="mkt-sticker"
            style={{ bottom: '18%', left: '12%', animationDelay: '1.4s' }}
          >
            <rect x="10" y="18" width="76" height="60" rx="18" fill="#ffcadc" stroke="#0f0f0f" strokeWidth="4" />
            <circle cx="34" cy="48" r="10" fill="#05c92f" stroke="#0f0f0f" strokeWidth="3" />
            <circle cx="62" cy="48" r="10" fill="#ffffff" stroke="#0f0f0f" strokeWidth="3" />
          </svg>
          <svg
            viewBox="0 0 96 96"
            aria-hidden="true"
            className="mkt-sticker"
            style={{ bottom: '20%', right: '11%', animationDelay: '2.1s' }}
          >
            <polygon points="48,10 86,48 48,86 10,48" fill="#e2f2e5" stroke="#0f0f0f" strokeWidth="4" strokeLinejoin="round" />
            <circle cx="48" cy="48" r="14" fill="#0f0f0f" />
          </svg>
          <div
            className="badge"
            style={{
              background: 'var(--ctrl-mint)',
              color: 'var(--ctrl-ink)',
              border: '2px solid var(--ctrl-ink)',
              marginBottom: '1.5rem',
              padding: '0.35rem 1rem',
              fontSize: '0.82rem',
            }}
          >
            ● Non-custodial · Paper-first · Risk-Gated Execution
          </div>
          <p className="mkt-surtitle">
            One deterministic engine for all your crypto strategies, risk caps,
            and Telegram alerts.
          </p>
          <h1 className="mkt-hero-title">
            <span>Take</span>
            <span className="mkt-hero-badge-icon" aria-hidden="true">
              P
            </span>
            <span>Control.</span>
          </h1>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.85rem',
              justifyContent: 'center',
              marginTop: '2.5rem',
            }}
          >
            <Link href="/dashboard" className="btn-ctrl btn-ctrl-green">
              <span>Open User Dashboard →</span>
            </Link>
            <Link href="/admin" className="btn-ctrl btn-ctrl-outline">
              <span>Inspect Admin Console</span>
            </Link>
          </div>
        </section>

        {/* 2. INTERACTIVE 3-COLUMN APP SHOWCASE */}
        <section id="showcase" className="mkt-section">
          <div className="mkt-inner">
            <div className="mkt-showcase-grid">
              <div className="mkt-pill-stack" role="tablist" aria-label="Platform pillars">
                {SHOWCASE_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    className={`mkt-pastel-tab ${activeTab === tab.id ? 'is-active' : ''}`}
                    style={{ background: tab.bg }}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <div
                      className="font-display"
                      style={{ fontSize: '1.65rem', fontWeight: 700 }}
                    >
                      {tab.title}
                    </div>
                    <div style={{ fontSize: '0.9rem', marginTop: '0.35rem', opacity: 0.85 }}>
                      {tab.subtitle}
                    </div>
                  </button>
                ))}
              </div>

              {/* Center Institutional Mobile/Terminal Frame */}
              <div className="mkt-phone-frame">
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '1.25rem',
                    }}
                  >
                    <span className="font-display" style={{ fontWeight: 700 }}>
                      Plexi Terminal
                    </span>
                    <span
                      className="badge"
                      style={{
                        background: 'rgba(5, 201, 47, 0.16)',
                        color: '#16e042',
                        border: 0,
                      }}
                    >
                      ● PAPER LIVE
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#8b96a8' }}>
                    {currentTab.metricLabel}
                  </div>
                  <div
                    className="tabular"
                    style={{
                      fontSize: '2.3rem',
                      fontWeight: 700,
                      marginTop: '0.2rem',
                    }}
                  >
                    {currentTab.metricValue}
                  </div>
                  <div
                    className="tabular"
                    style={{
                      fontSize: '0.88rem',
                      color: '#16e042',
                      fontWeight: 600,
                      marginBottom: '1.25rem',
                    }}
                  >
                    {currentTab.metricDelta}
                  </div>

                  {/* Mini SVG Equity Sparkline */}
                  <svg
                    viewBox="0 0 320 96"
                    width="100%"
                    height="96"
                    role="img"
                    aria-label="Simulated portfolio equity curve"
                    style={{ display: 'block', marginBottom: '1rem' }}
                  >
                    <defs>
                      <linearGradient id="mktEqGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#05c92f" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#05c92f" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M0 78 L36 72 L72 75 L108 58 L144 62 L180 42 L216 47 L252 28 L288 24 L320 12 L320 96 L0 96 Z"
                      fill="url(#mktEqGrad)"
                    />
                    <path
                      d="M0 78 L36 72 L72 75 L108 58 L144 62 L180 42 L216 47 L252 28 L288 24 L320 12"
                      fill="none"
                      stroke="#05c92f"
                      strokeWidth="3"
                    />
                  </svg>
                </div>

                <div
                  style={{
                    background: '#151c28',
                    borderRadius: '1.15rem',
                    padding: '1rem',
                    border: '1px solid #263144',
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: '#8b96a8', marginBottom: '0.3rem' }}>
                    Active Execution Event
                  </div>
                  <div className="tabular" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    {currentTab.highlight}
                  </div>
                </div>
              </div>

              {/* Right Contextual Callout */}
              <div className="mkt-callout-card">
                <div
                  className="badge"
                  style={{
                    background: currentTab.bg,
                    color: 'var(--ctrl-ink)',
                    border: '2px solid var(--ctrl-ink)',
                    marginBottom: '1rem',
                  }}
                >
                  {currentTab.title}
                </div>
                <h2
                  className="font-display"
                  style={{ fontSize: '1.75rem', margin: '0 0 0.85rem', lineHeight: 1.15 }}
                >
                  {currentTab.calloutTitle}
                </h2>
                <p style={{ color: 'var(--ctrl-ink-muted)', margin: '0 0 1.5rem' }}>
                  {currentTab.calloutBody}
                </p>
                <Link href="/dashboard" className="btn-ctrl">
                  <span>Try in Terminal →</span>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 3. MARKETS & VENUES SEARCH + VERTICAL DRUM */}
        <section id="markets" className="mkt-section mkt-section-grey">
          <div className="mkt-inner">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                gap: '3rem',
                alignItems: 'center',
              }}
            >
              <div>
                <h2 className="mkt-section-title">
                  4 strategies.
                  <br />
                  One risk engine.
                </h2>
                <p style={{ color: 'var(--ctrl-ink-muted)', fontSize: '1.1rem', maxWidth: '30rem' }}>
                  Run Donchian breakout, EMA trend following, capped grid/DCA,
                  and Z-score mean reversion across paper and testnet venues
                  with identical TypeScript/Python signal parity.
                </p>
                <div style={{ marginTop: '1.75rem', maxWidth: '26rem' }}>
                  <label htmlFor="market-search" className="skip-link">
                    Filter strategies or pairs
                  </label>
                  <input
                    id="market-search"
                    type="search"
                    placeholder="Search venues, pairs, or strategies..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.95rem 1.35rem',
                      borderRadius: '999px',
                      border: '2px solid var(--ctrl-ink)',
                      background: 'var(--ctrl-white)',
                      fontSize: '0.98rem',
                      color: 'var(--ctrl-ink)',
                    }}
                  />
                </div>
              </div>

              <div className="mkt-drum-wrap">
                <div className="mkt-drum-track">
                  {[...filteredMarkets, ...filteredMarkets].map((item, idx) => (
                    <div key={`${item.pair}-${idx}`} className="mkt-drum-item">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.75rem' }}>
                        <span
                          style={{
                            width: '1.15rem',
                            height: '1.15rem',
                            borderRadius: '999px',
                            background: item.dot,
                            border: '2px solid var(--ctrl-ink)',
                          }}
                        />
                        <span>{item.name}</span>
                      </span>
                      <span className="tabular" style={{ color: 'var(--ctrl-green-hover)' }}>
                        {item.pair} {item.change}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. VERTICAL FEATURE CARDS (Ctrl.xyz SliceTitleListVertical) */}
        <section className="mkt-section">
          <div className="mkt-inner">
            <h2 className="mkt-section-title" style={{ marginBottom: '2.5rem' }}>
              Capture every opportunity with strict risk gates.
            </h2>
            <div className="mkt-vertical-stack">
              <div className="mkt-vertical-card">
                <div>
                  <h3 className="font-display" style={{ fontSize: '2rem', margin: '0 0 0.75rem' }}>
                    Deterministic Trade Management
                  </h3>
                  <p style={{ color: 'var(--ctrl-ink-muted)', margin: 0, fontSize: '1.05rem' }}>
                    Every position enters with an ATR-calibrated stop loss, takes
                    a single idempotent partial at +1R, moves stop to breakeven,
                    and trails cleanly—even across worker restarts.
                  </p>
                </div>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <svg
                    viewBox="0 0 220 180"
                    width="210"
                    height="170"
                    aria-hidden="true"
                  >
                    <rect x="14" y="20" width="192" height="140" rx="24" fill="#9dc4f5" stroke="#0f0f0f" strokeWidth="3" />
                    <path d="M36 124 L76 92 L110 108 L152 60 L184 74" fill="none" stroke="#0f0f0f" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="152" cy="60" r="10" fill="#05c92f" stroke="#0f0f0f" strokeWidth="3" />
                    <rect x="36" y="38" width="76" height="24" rx="12" fill="#fbe74e" stroke="#0f0f0f" strokeWidth="2.5" />
                  </svg>
                </div>
              </div>

              <div className="mkt-vertical-card">
                <div>
                  <h3 className="font-display" style={{ fontSize: '2rem', margin: '0 0 0.75rem' }}>
                    TypeScript &amp; Python Research Parity
                  </h3>
                  <p style={{ color: 'var(--ctrl-ink-muted)', margin: 0, fontSize: '1.05rem' }}>
                    Backtest Donchian, EMA trend, capped grid/DCA, and mean
                    reversion in FastAPI with walk-forward splits, fees, and
                    slippage that match live execution formulas.
                  </p>
                </div>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <svg
                    viewBox="0 0 180 180"
                    width="150"
                    height="150"
                    aria-hidden="true"
                  >
                    <circle cx="90" cy="90" r="70" fill="#ffcadc" stroke="#0f0f0f" strokeWidth="3" />
                    <rect x="48" y="64" width="34" height="58" rx="8" fill="#05c92f" stroke="#0f0f0f" strokeWidth="3" />
                    <rect x="98" y="46" width="34" height="76" rx="8" fill="#fbe74e" stroke="#0f0f0f" strokeWidth="3" />
                  </svg>
                </div>
              </div>

              <div className="mkt-vertical-card">
                <div>
                  <h3 className="font-display" style={{ fontSize: '2rem', margin: '0 0 0.75rem' }}>
                    Telegram Alerts &amp; 2FA /closeall
                  </h3>
                  <p style={{ color: 'var(--ctrl-ink-muted)', margin: 0, fontSize: '1.05rem' }}>
                    Link with a one-time code, monitor fills and SL moves in
                    real time, pause or resume bots, and trigger 2FA-verified
                    emergency closes from anywhere.
                  </p>
                </div>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <svg
                    viewBox="0 0 180 180"
                    width="140"
                    height="140"
                    aria-hidden="true"
                  >
                    <rect x="20" y="20" width="140" height="140" rx="28" fill="#fbe74e" stroke="#0f0f0f" strokeWidth="3" />
                    <path d="M52 72 H128 V118 H84 L62 136 V118 H52 Z" fill="#05c92f" stroke="#0f0f0f" strokeWidth="3" strokeLinejoin="round" />
                    <circle cx="76" cy="95" r="5" fill="#0f0f0f" />
                    <circle cx="92" cy="95" r="5" fill="#0f0f0f" />
                    <circle cx="108" cy="95" r="5" fill="#0f0f0f" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. 3-COLUMN TRUST BENTO (Ctrl.xyz Pastel Blocks) */}
        <section className="mkt-section mkt-section-grey">
          <div className="mkt-inner">
            <h2 className="mkt-section-title" style={{ marginBottom: '2.5rem' }}>
              Engineered like an institutional desk.
            </h2>
            <div className="mkt-bento-grid">
              <div className="mkt-bento-card" style={{ background: 'var(--ctrl-sky)' }}>
                <div className="font-display" style={{ fontSize: '3.2rem', fontWeight: 700 }}>
                  100%
                </div>
                <div>
                  <h3 className="font-display" style={{ fontSize: '1.5rem', margin: '0 0 0.5rem' }}>
                    Risk &amp; Trade Management Coverage
                  </h3>
                  <p style={{ margin: 0, opacity: 0.85 }}>
                    Deterministic sizing, partial take-profit, breakeven move,
                    and restart idempotency proven by automated unit suites.
                  </p>
                </div>
              </div>

              <div className="mkt-bento-card" style={{ background: 'var(--ctrl-pink)' }}>
                <div className="font-display" style={{ fontSize: '3.2rem', fontWeight: 700 }}>
                  0 Keys
                </div>
                <div>
                  <h3 className="font-display" style={{ fontSize: '1.5rem', margin: '0 0 0.5rem' }}>
                    Zero Withdrawal Exposure
                  </h3>
                  <p style={{ margin: 0, opacity: 0.85 }}>
                    AES-256-GCM envelope encryption per account. Withdrawal-enabled
                    API keys are rejected automatically before storage.
                  </p>
                </div>
              </div>

              <div className="mkt-bento-card" style={{ background: 'var(--ctrl-lemon)' }}>
                <div className="font-display" style={{ fontSize: '3.2rem', fontWeight: 700 }}>
                  60s
                </div>
                <div>
                  <h3 className="font-display" style={{ fontSize: '1.5rem', margin: '0 0 0.5rem' }}>
                    Continuous Reconciliation
                  </h3>
                  <p style={{ margin: 0, opacity: 0.85 }}>
                    Internal state is checked against venue positions every
                    minute. Any mismatch pauses the bot and raises an alert.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. SECURITY CARDS */}
        <section id="security" className="mkt-section mkt-section-grey">
          <div className="mkt-inner">
            <h2 className="mkt-section-title" style={{ marginBottom: '2.5rem' }}>
              Safety is never optional.
            </h2>
            <div className="mkt-security-grid">
              {[
                {
                  num: '01',
                  title: 'AES-256-GCM Envelope',
                  body: 'Fresh 256-bit data key per exchange account, AAD-bound to account ID, with versioned keyring rotation.',
                },
                {
                  num: '02',
                  title: 'TOTP 2FA & RBAC',
                  body: 'RFC 6238 2FA with recovery codes, session rotation, revocation, and strict cross-user ownership checks.',
                },
                {
                  num: '03',
                  title: 'Fail-Closed Circuit Breakers',
                  body: 'Stale quotes, abnormal spreads, daily drawdown limits, and repeated venue errors halt execution automatically.',
                },
                {
                  num: '04',
                  title: 'Telegram /closeall 2FA',
                  body: 'Signed callback payloads, rate limiting, and mandatory 2FA verification before emergency mass-close commands.',
                },
              ].map((card) => (
                <div key={card.num} className="mkt-security-card" style={{ background: 'var(--ctrl-white)' }}>
                  <span className="font-mono" style={{ fontSize: '0.85rem', fontWeight: 700 }}>
                    {card.num}
                  </span>
                  <div>
                    <h3 className="font-display" style={{ fontSize: '1.35rem', margin: '0 0 0.6rem' }}>
                      {card.title}
                    </h3>
                    <p style={{ margin: 0, color: 'var(--ctrl-ink-muted)', fontSize: '0.92rem' }}>
                      {card.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. FAQ ACCORDION */}
        <section className="mkt-section">
          <div className="mkt-inner" style={{ maxWidth: 920 }}>
            <h2 className="mkt-section-title" style={{ marginBottom: '2rem' }}>
              Questions, answered.
            </h2>
            <div className="mkt-faq-list">
              {FAQS.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className={`mkt-faq-item ${open ? 'is-open' : ''}`}
                  >
                    <button
                      type="button"
                      className="mkt-faq-trigger"
                      aria-expanded={open}
                      onClick={() => setOpenFaq(open ? null : idx)}
                    >
                      <span>{item.q}</span>
                      <span className="mkt-faq-plus" aria-hidden="true">
                        +
                      </span>
                    </button>
                    {open && (
                      <div
                        style={{
                          padding: '0 2rem 1.75rem',
                          color: 'var(--ctrl-ink-muted)',
                          fontSize: '1rem',
                        }}
                      >
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 7. FOOTER */}
        <footer className="mkt-section mkt-section-grey" style={{ paddingBottom: '6.5rem' }}>
          <div className="mkt-inner">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '2.5rem',
                marginBottom: '3rem',
              }}
            >
              <div>
                <h2 className="font-display" style={{ fontSize: '2.2rem', margin: '0 0 0.75rem' }}>
                  Trade disciplined.
                </h2>
                <p style={{ color: 'var(--ctrl-ink-muted)', margin: '0 0 1.25rem' }}>
                  Get release notes and walk-forward research summaries.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newsletter) setSubscribed(true);
                  }}
                  style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}
                >
                  <label htmlFor="newsletter-email" className="skip-link">
                    Email address
                  </label>
                  <input
                    id="newsletter-email"
                    type="email"
                    required
                    placeholder="you@desk.io"
                    value={newsletter}
                    onChange={(e) => setNewsletter(e.target.value)}
                    style={{
                      padding: '0.65rem 1.1rem',
                      borderRadius: '999px',
                      border: '2px solid var(--ctrl-ink)',
                      background: 'var(--ctrl-white)',
                      minWidth: 210,
                    }}
                  />
                  <button type="submit" className="btn-ctrl">
                    <span>{subscribed ? 'Subscribed' : 'Subscribe'}</span>
                  </button>
                </form>
              </div>

              <div>
                <h3 className="font-display" style={{ margin: '0 0 0.75rem' }}>
                  Workspaces
                </h3>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                  <li><Link href="/dashboard">User Trading Terminal</Link></li>
                  <li><Link href="/admin">Admin Operations Console</Link></li>
                  <li><Link href="/strategies">Strategies &amp; Backtest Studio</Link></li>
                  <li><Link href="/exchanges">Exchange Key Wizard</Link></li>
                </ul>
              </div>

              <div>
                <h3 className="font-display" style={{ margin: '0 0 0.75rem' }}>
                  Safety &amp; Controls
                </h3>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                  <li><Link href="/onboarding">Onboarding Quiz &amp; 2FA</Link></li>
                  <li><Link href="/risk">Risk Limits &amp; Telegram</Link></li>
                  <li><Link href="/journal">Trade Journal</Link></li>
                </ul>
              </div>
            </div>

            <div
              style={{
                borderTop: '1px solid var(--ctrl-divider)',
                paddingTop: '1.5rem',
                fontSize: '0.84rem',
                color: 'var(--ctrl-ink-muted)',
              }}
            >
              Trading involves substantial risk of loss. Plexi Bot provides
              automation tools, not investment advice, and past or simulated
              performance does not guarantee future results.
            </div>
          </div>
        </footer>
      </main>

      {/* Ctrl.xyz Floating Bottom CTA */}
      <Link href="/dashboard" className="mkt-floating-cta">
        <span className="mkt-floating-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span>Launch Paper Terminal</span>
      </Link>
    </div>
  );
}
