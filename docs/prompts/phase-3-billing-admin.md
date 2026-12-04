# PHASE 3: Billing, Commission and Admin

You are a principal engineer building **Plexi Bot**. First read `PLEXI_SPEC.md` and `PROGRESS.md`. Follow section 0 and section 2 throughout. Do this phase only. Phases 0 to 2 are complete.

## Goal
Monetisation that is correct, auditable and safe: subscriptions, entitlements, high-water-mark commission, rebate attribution, and an admin console.

## Deliverables

### 1. Subscription billing
- Provider abstraction with Stripe and Paystack implementations (cards, local payment methods).
- Plans: Free (paper only), Starter, Pro, Elite, defined in config with prices per currency.
- Checkout, upgrade, downgrade, cancel, proration, failed-payment retries with a grace period, invoices and receipts.
- Webhooks: signature verification, idempotent handling, replay safety, event log.

### 2. Entitlements
- Central entitlement service: number of bots, strategies, exchanges, backtest quota, Studio features.
- Enforced server-side in API, worker and Telegram. Downgrade behaviour defined (pause excess bots, never close positions silently).

### 3. Equity tracking and commission ledger
- Equity snapshots per user and exchange account (periodic, plus on every close), derived from fills and exchange balances, never from client input.
- **High-water mark** model: per user, track HWM. Commission applies only to new net profit above the HWM in each billing period. Define handling of deposits and withdrawals so they do not count as profit or loss (document the approach in an ADR).
- Commission rate per plan. Monthly invoice job. Immutable ledger entries with before and after HWM, calculation inputs and a hash chain or equivalent tamper evidence.
- Users see a transparent breakdown of how each charge was calculated.
- Property-based tests for the HWM logic (deposits, withdrawals, drawdown then recovery, multiple periods).

### 4. Rebate attribution
Store broker or exchange attribution IDs per trade and per user. Report rebate estimates in admin (actual payouts are reconciled manually).

### 5. Reconciliation hardening
Extend the reconciliation job with balance checks. Auto-pause plus alert on mismatch. Admin view of reconciliation events.

### 6. Admin console (`apps/web` admin area)
- Users, plans, subscriptions, bots and statuses, exchange accounts (never show keys).
- Platform kill switch and per-user or per-strategy kill switches with reason and audit.
- Commission ledger viewer, invoice status, manual adjustment with required reason and dual approval.
- Audit log viewer, risk events, reconciliation events, system health.
- Admin actions require 2FA and are fully audited.

### 7. Legal and compliance scaffolding
Terms of service and risk disclosure pages (placeholder text clearly marked for legal review), disclosure version tracking, region blocking configuration, and a data export and deletion flow.

## Definition of done
Everything in section 13, plus:
- Billing tests use provider test modes and mocked webhooks, including duplicate and out-of-order events.
- Commission tests prove: no charge on losses, no double charge, no charge on deposits, correct charge after drawdown recovery.
- An admin cannot see decrypted keys. Verified by test.

## End of phase
Update `PROGRESS.md`. Summarise, list assumptions and open issues, include a worked commission example. Then STOP.
