'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';

const USER_LINKS = [
  { href: '/dashboard', label: 'Trading Terminal', tag: 'LIVE' },
  { href: '/strategies', label: 'Strategies & Studio' },
  { href: '/exchanges', label: 'Exchanges & Keys' },
  { href: '/risk', label: 'Risk & Telegram' },
  { href: '/onboarding', label: 'Onboarding & 2FA' },
  { href: '/journal', label: 'Trade Journal' },
  { href: '/billing', label: 'Billing & Plans' },
  { href: '/legal', label: 'Legal & Compliance' },
];

const TICKERS = [
  { pair: 'BTC/USD', price: '97,420.50', change: '+2.84%', up: true },
  { pair: 'ETH/USD', price: '3,618.20', change: '+1.92%', up: true },
  { pair: 'SOL/USD', price: '234.15', change: '+5.14%', up: true },
  { pair: 'AVAX/USD', price: '49.82', change: '-0.74%', up: false },
  { pair: 'ARB/USD', price: '1.142', change: '+3.21%', up: true },
  { pair: 'OP/USD', price: '2.485', change: '+1.45%', up: true },
  { pair: 'SUI/USD', price: '4.120', change: '+6.08%', up: true },
  { pair: 'BONK/SOL', price: '0.000038', change: '+18.40%', up: true },
  { pair: 'WIF/SOL', price: '3.140', change: '+11.25%', up: true },
  { pair: 'POPCAT/SOL', price: '1.420', change: '-4.12%', up: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isMarketing = pathname === '/';
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    if (isMarketing) {
      document.documentElement.setAttribute('data-theme', 'light');
      return;
    }
    const saved = window.localStorage.getItem('plexi_theme');
    const resolved = saved === 'light' || saved === 'dark' ? saved : 'dark';
    setTheme(resolved);
    document.documentElement.setAttribute('data-theme', resolved);
    setSignedIn(Boolean(getToken()));
  }, [isMarketing, pathname]);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    window.localStorage.setItem('plexi_theme', next);
    document.documentElement.setAttribute('data-theme', next);
  }

  async function logout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during logout
    }
    setToken(null);
    setSignedIn(false);
    window.location.href = '/dashboard';
  }

  if (isMarketing) {
    return (
      <>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
      </>
    );
  }

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Live CoinGecko / GMGN style market ticker tape */}
      <div className="ticker-bar" aria-label="Market prices">
        <div className="ticker-track">
          {[...TICKERS, ...TICKERS].map((t, i) => (
            <span
              key={`${t.pair}-${i}`}
              className="tabular"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <strong>{t.pair}</strong>
              <span>${t.price}</span>
              <span style={{ color: t.up ? 'var(--success)' : 'var(--danger)' }}>
                {t.change}
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="app-layout">
        <aside className="app-sidebar" aria-label="Workspace navigation">
          <div>
            <Link
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.6rem',
                fontWeight: 700,
                fontSize: '1.15rem',
                marginBottom: '1.25rem',
                padding: '0 0.4rem',
              }}
              className="font-display"
            >
              <span className="mkt-logo-mark" style={{ width: '2rem', height: '2rem', fontSize: '0.95rem' }}>
                P
              </span>
              Plexi Bot
            </Link>

            <div
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                padding: '0 0.75rem 0.4rem',
              }}
            >
              User Workspace
            </div>
            <nav className="sidebar-nav">
              {USER_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="sidebar-link"
                  aria-current={pathname === item.href ? 'page' : undefined}
                >
                  <span>{item.label}</span>
                  {item.tag && <span className="badge badge-success">{item.tag}</span>}
                </Link>
              ))}
            </nav>

            <div
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                padding: '1.25rem 0.75rem 0.4rem',
              }}
            >
              Operations
            </div>
            <nav className="sidebar-nav">
              <Link
                href="/admin"
                className="sidebar-link"
                aria-current={pathname === '/admin' ? 'page' : undefined}
              >
                <span>Admin Console</span>
                <span className="badge badge-warning">OPS</span>
              </Link>
              <Link href="/" className="sidebar-link">
                <span>Marketing Site ↗</span>
              </Link>
            </nav>
          </div>

          <div
            className="card"
            style={{ padding: '0.85rem', background: 'var(--surface-alt)', borderRadius: '0.75rem' }}
          >
            <div style={{ fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.25rem' }}>
              Safety Engine Active
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Paper-first mode · Withdrawal-disabled keys · 1-min reconciliation
            </div>
          </div>
        </aside>

        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <header className="app-topbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <span className="badge badge-success">● Engine Ready</span>
              <span className="badge badge-warning">Paper Mode Default</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              >
                {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
              </button>
              {signedIn && (
                <button type="button" className="btn" onClick={logout}>
                  Sign out
                </button>
              )}
            </div>
          </header>

          <main id="main-content" className="app-main">
            {children}
          </main>

          <footer className="footer">
            Trading involves substantial risk of loss. Plexi Bot provides
            automation tools, not investment advice, and past or simulated
            performance does not guarantee future results.
          </footer>
        </div>
      </div>
    </>
  );
}
