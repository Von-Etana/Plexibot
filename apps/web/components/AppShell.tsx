'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';
import { useUiMode } from './ui/UiModeContext';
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

const INVEST_LINKS = [
  { href: '/dashboard', label: 'Home', proLabel: 'Dashboard', shortLabel: 'Home', icon: HomeIcon },
  { href: '/strategies', label: 'Invest & Bots', proLabel: 'Strategies', shortLabel: 'Invest', icon: BotIcon },
  { href: '/recommendations', label: 'Top Traders', proLabel: 'Top Traders', shortLabel: 'Traders', icon: SparkleIcon },
] as const;

const CUSTODY_LINKS = [
  { href: '/wallets', label: 'Wallets', proLabel: 'Wallets', shortLabel: 'Wallets', icon: WalletIcon },
  { href: '/exchanges', label: 'Exchanges', proLabel: 'Exchanges', shortLabel: 'Exchanges', icon: ExchangeIcon },
  { href: '/journal', label: 'Trade Notes', proLabel: 'Trade Journal', shortLabel: 'Journal', icon: BookIcon },
] as const;

const SAFETY_LINKS = [
  { href: '/risk', label: 'Safety Limits', proLabel: 'Risk & Alerts', icon: ShieldIcon },
  { href: '/setup', label: 'Setup Guide', proLabel: 'Setup Checklist', icon: SparkleIcon },
  { href: '/onboarding', label: 'Guided Setup', proLabel: 'Onboarding', icon: RocketIcon },
  { href: '/billing', label: 'Plan & Fees', proLabel: 'Billing & Plans', icon: CardBillingIcon },
  { href: '/legal', label: 'Legal & Terms', proLabel: 'Legal & Privacy', icon: ShieldIcon },
] as const;

const MOBILE_DOCK_LINKS = [
  { href: '/dashboard', shortLabel: 'Home', icon: HomeIcon },
  { href: '/strategies', shortLabel: 'Invest', icon: BotIcon },
  { href: '/recommendations', shortLabel: 'Traders', icon: SparkleIcon },
  { href: '/wallets', shortLabel: 'Wallets', icon: WalletIcon },
] as const;

const ROUTE_TITLES: Record<string, { simple: string; pro: string }> = {
  '/dashboard': { simple: 'Home', pro: 'Dashboard' },
  '/strategies': { simple: 'Invest & Bots', pro: 'Strategies' },
  '/recommendations': { simple: 'Top Traders', pro: 'Top 10 Traders' },
  '/wallets': { simple: 'Wallets', pro: 'Wallets' },
  '/wallets/transactions': { simple: 'Activity', pro: 'Transactions' },
  '/risk': { simple: 'Safety Limits', pro: 'Risk Score' },
  '/onboarding': { simple: 'Guided Setup', pro: 'Onboarding' },
  '/setup': { simple: 'Setup Guide', pro: 'Get Started' },
  '/exchanges': { simple: 'Exchanges', pro: 'Exchanges' },
  '/journal': { simple: 'Trade Notes', pro: 'Journal' },
  '/billing': { simple: 'Plan & Fees', pro: 'Billing' },
  '/legal': { simple: 'Legal & Terms', pro: 'Legal' },
  '/admin': { simple: 'Admin Ops', pro: 'Admin Ops' },
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isMarketing = pathname === '/';
  const { uiMode, setUiMode, isSimple } = useUiMode();
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [signedIn, setSignedIn] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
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
    const hasToken = Boolean(getToken());
    setSignedIn(hasToken);
    if (hasToken) {
      void apiFetch<{ user: { role?: string } }>('/auth/me')
        .then((res) => setIsAdmin(res.user?.role === 'admin'))
        .catch(() => setIsAdmin(false));
    } else {
      setIsAdmin(false);
    }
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
    setIsAdmin(false);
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

  const routeEntry = ROUTE_TITLES[pathname];
  const pageTitle = routeEntry
    ? isSimple
      ? routeEntry.simple
      : routeEntry.pro
    : pathname.startsWith('/wallets/')
      ? 'Wallet Detail'
      : 'Plexi';

  const isMoreActive =
    pathname === '/exchanges' ||
    pathname === '/journal' ||
    SAFETY_LINKS.some((item) => pathname === item.href) ||
    pathname === '/admin';

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="app-layout">
        {/* Desktop Obsidian Left Sidebar */}
        <aside className="app-sidebar" aria-label="Workspace navigation">
          <div>
            <Link href="/" className="sidebar-brand">
              <span className="sidebar-logo-orb">P</span>
              <span>Plexi Bot</span>
            </Link>

            <div className="sidebar-section-label">Invest</div>
            <nav className="sidebar-nav">
              {INVEST_LINKS.map((item) => {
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
                      <span>{isSimple ? item.label : item.proLabel}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>

            <div className="sidebar-section-label">Money &amp; Custody</div>
            <nav className="sidebar-nav">
              {CUSTODY_LINKS.map((item) => {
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
                      <span>{isSimple ? item.label : item.proLabel}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>

            <div className="sidebar-section-label">Protection &amp; Plan</div>
            <nav className="sidebar-nav">
              {SAFETY_LINKS.map((item) => {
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
                      <span>{isSimple ? item.label : item.proLabel}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>

            {isAdmin && (
              <>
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
              </>
            )}
          </div>

          <div className="sidebar-footer-card">
            <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.2rem' }}>
              {isSimple ? 'Practice Mode Protection' : 'Paper-First Guard Active'}
            </div>
            <p className="muted" style={{ fontSize: '0.74rem' }}>
              {isSimple
                ? 'Start with simulated funds before connecting real capital.'
                : 'Hard risk gates enforce stop-loss & daily loss limits on every strategy.'}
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
                <div className="pill-tabs" role="group" aria-label="Experience level" style={{ padding: '0.18rem' }}>
                  <button
                    type="button"
                    className={`pill-tab${uiMode === 'simple' ? ' active' : ''}`}
                    style={{ padding: '0.32rem 0.7rem', fontSize: '0.74rem' }}
                    onClick={() => setUiMode('simple')}
                  >
                    Simple
                  </button>
                  <button
                    type="button"
                    className={`pill-tab${uiMode === 'pro' ? ' active' : ''}`}
                    style={{ padding: '0.32rem 0.7rem', fontSize: '0.74rem' }}
                    onClick={() => setUiMode('pro')}
                  >
                    Pro
                  </button>
                </div>

                <span className="badge badge-warning" aria-label="Execution mode">
                  {isSimple ? 'Practice Mode' : 'Paper default'}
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

      {/* Mobile Floating Frosted-Glass Bottom Pill Dock */}
      <div className="mobile-pill-dock-wrap">
        <nav className="mobile-pill-dock" aria-label="Mobile primary navigation">
          {MOBILE_DOCK_LINKS.map((item) => {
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
                <strong style={{ fontSize: '1.05rem' }}>Safety &amp; Account</strong>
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
              {[...CUSTODY_LINKS.filter((c) => c.href !== '/wallets'), ...SAFETY_LINKS].map((item) => {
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
                    <span>{isSimple ? item.label : item.proLabel}</span>
                  </Link>
                );
              })}
              {isAdmin && (
                <Link
                  href="/admin"
                  className="mobile-sheet-item"
                  aria-current={pathname === '/admin' ? 'page' : undefined}
                  onClick={() => setSheetOpen(false)}
                >
                  <AdminIcon size={18} />
                  <span>Admin Ops</span>
                </Link>
              )}
              <Link
                href="/"
                className="mobile-sheet-item"
                onClick={() => setSheetOpen(false)}
              >
                <RocketIcon size={18} />
                <span>Home Site ↗</span>
              </Link>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
