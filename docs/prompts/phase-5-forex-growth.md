# PHASE 5: Forex and Growth

You are a principal engineer building **Plexi Bot**. First read `PLEXI_SPEC.md` and `PROGRESS.md`. Follow section 0 and section 2 throughout. Do this phase only. Phases 0 to 4 are complete and the closed beta has run on crypto.

## Goal
Add forex support and growth features without weakening any safety property.

## Deliverables

### 1. Forex adapter (`packages/exchange`)
- Implement the same exchange interface for OANDA and cTrader Open API (choose per ADR; default OANDA first). Handle forex specifics: lot and unit sizing, pip value, leverage and margin, spreads, swap, trading hours and weekend gaps, instrument metadata.
- Validate credentials and permissions on connect. Practice or demo accounts first.
- Update the risk engine for forex: margin and leverage limits, currency exposure and correlation caps, news-time spread circuit breaker.
- Port the trade management module for forex (pip-based R, ATR in price units). All section 5 tests must pass for forex instruments.

### 2. Optional MT5 bridge
- Provide an adapter behind the same interface using a managed MetaTrader bridge. Make it a paid-tier option because hosting terminals scales with users.
- Document cost per account, failure modes, and reconciliation approach. Auto-pause on bridge outage.

### 3. Forex strategies
Session breakout (London and New York), forex-tuned trend and mean reversion presets, and a currency-strength filter. Each with param schemas, docs and walk-forward backtests including spread and swap costs.

### 4. Growth features
- Referral programme with tracked attribution and rewards (credits or discounts), fraud checks.
- Verified performance pages: opt-in public pages built from the platform ledger (live results only, labelled with period, drawdown and disclaimers). No backtests presented as live results.
- Strategy marketplace and copy-trading groundwork: strategy creators publish configurations, followers copy with their own risk limits. Revenue share rules defined in an ADR. Include legal review flags.
- Mobile PWA with install prompt, push notifications, and offline-safe views.
- Public API for Studio users: scoped API tokens, rate limits, OpenAPI docs, webhooks.

### 5. Analytics
Product analytics (activation, paper-to-live conversion, retention), revenue dashboards (MRR, churn, commission, rebates), cohort views for admin.

### 6. Compliance and operations
- Jurisdiction-aware onboarding (region restrictions, KYC provider integration hook).
- Support tooling: impersonation-free user diagnostics, ticket links, canned diagnostics export.

## Definition of done
Everything in section 13, plus:
- Forex management-module tests pass with spread, swap and weekend-gap cases.
- Forex paper trading runs a full week on a demo account with reconciliation clean.
- Marketplace and referral flows have abuse and fraud tests.

## End of phase
Update `PROGRESS.md`. Summarise, list assumptions and open issues, and list items needing legal review before public launch. Then STOP.
