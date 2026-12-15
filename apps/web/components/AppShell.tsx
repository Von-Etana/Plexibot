'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';
import {
  AdminIcon,
  BookIcon,
  BotIcon,
  CardBillingIcon,
  ExchangeIcon,
  GridMoreIcon,
  HomeIcon,
  LogOutIcon,
  MoonIcon,
  RocketIcon,
  ShieldIcon,
  SparkleIcon,
  SunIcon,
  WalletIcon,
} from './ui/Icons';

const PRIMARY_LINKS = [
  { href: '/dashboard', label: 'Dashboard', shortLabel: 'Home', icon: HomeIcon },
  { href: '/strategies', label: 'Strategies', shortLabel: 'Bots', icon: BotIcon },
  { href: '/wallets', label: 'Wallets', shortLabel: 'Wallets', icon: WalletIcon },
  { href: '/risk', label: 'Risk & Alerts', shortLabel: 'Risk', icon: ShieldIcon },
] as const;

const SECONDARY_LINKS = [
  { href: '/onboarding', label: 'Onboarding', icon: RocketIcon },
  { href: '/setup', label: 'Setup Checklist', icon: SparkleIcon },
  { href: '/exchanges', label: 'Exchanges', icon: ExchangeIcon },
  { href: '/recommendations', label: 'Wallet Ideas', icon: SparkleIcon },
  { href: '/journal', label: 'Trade Journal', icon: BookIcon },
  { href: '/billing', label: 'Billing & Plans', icon: CardBillingIcon },
  { href: '/legal', label: 'Legal & Privacy', icon: ShieldIcon },
] as const;

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/strategies': 'Strategies',
  '/wallets': 'Wallets',
  '/wallets/transactions': 'Activity',
  '/risk': 'Risk Score',
  '/onboarding': 'Onboarding',
  '/setup': 'Get Started',
  '/exchanges': 'Exchanges',
  '/recommendations': 'Wallet Ideas',
  '/journal': 'Journal',
  '/billing': 'Billing',
  '/legal': 'Legal',
  '/admin': 'Admin Ops',
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isMarketing = pathname === '/';
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [signedIn, setSignedIn] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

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

  const pageTitle =
    ROUTE_TITLES[pathname] ??
    (pathname.startsWith('/wallets/') ? 'Wallet Detail' : 'Plexi Terminal');

  const isMoreActive =
    SECONDARY_LINKS.some((item) => pathname === item.href) || pathname === '/admin';

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="app-layout">
        {/* Desktop Obsidian Left Sidebar (Image 2 Reference) */}
        <aside className="app-sidebar" aria-label="Workspace navigation">
          <div>
            <Link href="/" className="sidebar-brand">
              <span className="sidebar-logo-orb">P</span>
              <span>Plexi Bot</span>
            </Link>

            <div className="sidebar-section-label">Core Terminal</div>
            <nav className="sidebar-nav">
              {PRIMARY_LINKS.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href ||
                  (item.href === '/wallets' && pathname.startsWith('/wallets/'));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="sidebar-link"
                    aria-current={active ? 'page' : undefined}
                  >
                    <span className="sidebar-link-inner">
                      <Icon size={18} className="sidebar-icon" />
                      <span>{item.label}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>

            <div className="sidebar-section-label">Workspace</div>
            <nav className="sidebar-nav">
              {SECONDARY_LINKS.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="sidebar-link"
                    aria-current={pathname === item.href ? 'page' : undefined}
                  >
                    <span className="sidebar-link-inner">
                      <Icon size={18} className="sidebar-icon" />
                      <span>{item.label}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>

            <div className="sidebar-section-label">Operations</div>
            <nav className="sidebar-nav">
              <Link
                href="/admin"
                className="sidebar-link"
                aria-current={pathname === '/admin' ? 'page' : undefined}
              >
                <span className="sidebar-link-inner">
                  <AdminIcon size={18} className="sidebar-icon" />
                  <span>Admin Console</span>
                </span>
                <span className="badge badge-warning">OPS</span>
              </Link>
            </nav>
          </div>

          <div className="sidebar-footer-card">
            <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.2rem' }}>
              Paper-First Guard Active
            </div>
            <p className="muted" style={{ fontSize: '0.74rem' }}>
              Hard risk gates enforce stop-loss &amp; daily loss limits on every strategy.
            </p>
            {signedIn && (
              <button
                type="button"
                className="btn"
                onClick={logout}
                style={{ width: '100%', marginTop: '0.75rem', minHeight: '2.2rem', fontSize: '0.8rem' }}
              >
                <LogOutIcon size={15} />
                <span>Log out</span>
              </button>
            )}
          </div>
        </aside>

        {/* Main Framed Bento Workspace */}
        <div className="app-workspace">
          <div className="app-frame">
            <header className="app-topbar">
              <div className="topbar-left">
                <Link href="/dashboard" className="topbar-avatar" aria-label="Plexi Home">
                  PB
                </Link>
                <span className="topbar-page-title">{pageTitle}</span>
              </div>

              <div className="topbar-actions">
                <span className="badge badge-warning" aria-label="Execution mode">
                  Paper default
                </span>
                <button
                  type="button"
                  className="icon-pill-btn"
                  onClick={toggleTheme}
                  aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
                  title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
                >
                  {theme === 'light' ? <MoonIcon size={17} /> : <SunIcon size={17} />}
                </button>
                {signedIn && (
                  <button
                    type="button"
                    className="icon-pill-btn"
                    onClick={logout}
                    aria-label="Sign out"
                    title="Sign out"
                  >
                    <LogOutIcon size={17} />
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
      </div>

      {/* Mobile Floating Frosted-Glass Bottom Pill Dock (Image 1 Reference) */}
      <div className="mobile-pill-dock-wrap">
        <nav className="mobile-pill-dock" aria-label="Mobile primary navigation">
          {PRIMARY_LINKS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href === '/wallets' && pathname.startsWith('/wallets/'));
            return (
              <Link
                key={item.href}
                href={item.href}
                className="dock-item"
                aria-current={active ? 'page' : undefined}
                onClick={() => setSheetOpen(false)}
              >
                <Icon size={19} />
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className={`dock-item${sheetOpen || isMoreActive ? ' active' : ''}`}
            aria-expanded={sheetOpen}
            aria-controls="mobile-more-sheet"
            onClick={() => setSheetOpen((open) => !open)}
          >
            <GridMoreIcon size={19} />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Mobile Slide-Up Bottom Sheet */}
      {sheetOpen && (
        <div className="mobile-sheet-backdrop" onClick={() => setSheetOpen(false)}>
          <nav
            id="mobile-more-sheet"
            className="mobile-sheet"
            aria-label="More workspace routes"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mobile-sheet-handle" />
            <div className="section-heading" style={{ marginBottom: '0.85rem' }}>
              <div>
                <p className="eyebrow">Plexi Workspace</p>
                <strong style={{ fontSize: '1.05rem' }}>All Modules</strong>
              </div>
              <button
                type="button"
                className="btn"
                style={{ minHeight: '2.1rem', padding: '0.35rem 0.85rem' }}
                onClick={() => setSheetOpen(false)}
              >
                Close
              </button>
            </div>

            <div className="mobile-sheet-grid">
              {SECONDARY_LINKS.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="mobile-sheet-item"
                    aria-current={pathname === item.href ? 'page' : undefined}
                    onClick={() => setSheetOpen(false)}
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
              <Link
                href="/admin"
                className="mobile-sheet-item"
                aria-current={pathname === '/admin' ? 'page' : undefined}
                onClick={() => setSheetOpen(false)}
              >
                <AdminIcon size={18} />
                <span>Admin Ops</span>
              </Link>
              <Link
                href="/"
                className="mobile-sheet-item"
                onClick={() => setSheetOpen(false)}
              >
                <RocketIcon size={18} />
                <span>Marketing ↗</span>
              </Link>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
