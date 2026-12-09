# Plexi Bot progress

## Phase 0 · Foundations implemented, Compose verification pending

Local checks on 2026-12-04:

| Command or check | Observed result |
|---|---|
| `pnpm install --frozen-lockfile` | Completed |
| `pnpm exec turbo run lint typecheck test build` | 40 successful tasks across 10 workspaces |
| Node test suites | 6 cryptography, 1 environment and 1 HTTP suite passed |
| `python -m unittest discover -s services/research` | 1 test passed |
| `pnpm audit --audit-level high` | No known vulnerabilities found |
| Production Next.js server on loopback | GET / returned HTTP 200 and paper environment text |
| Embedded PostgreSQL check | Applied relational DDL and ran seed twice. Observed 1 user, 1 account and 60 candles. Excluded TimescaleDB extension and hypertable calls from this check. |

## Known limitations and next steps

Docker and WSL are unavailable on the development host. CI includes a fresh Compose boot, readiness checks, migration replay and a real TimescaleDB hypertable assertion. That integration run remains outstanding. Use the [demo instructions](README.md) on a Docker host. The Phase 0 acceptance tag is pending the full integration run.

Risk and trade management coverage starts with their implementation in Phase 1. Worker and Telegram health probes are the only active functions in those processes. The web entry point identifies the paper environment. The dashboard reference frames are recorded in [ADR 0001](docs/adr/0001-architecture.md).

## Phase 1 · In progress

The owner authorized continuing on 2026-12-04 and requested continuation on 2026-12-05. Implemented shared strategy and trade types, validated EMA and Donchian signals, risk limits and reason codes, long and short trade management, idempotent paper fills, a transactional PostgreSQL paper runtime with relational projections, worker polling, a Bybit/OKX sandbox adapter with permission checks, and a Python research endpoint with signal parity tests.

Checks observed on 2026-12-05:

| Check | Result |
|---|---|
| `pnpm exec turbo run test typecheck lint build --concurrency=3` | 40 successful tasks |
| `python -m unittest discover -s services/research` | 2 tests passed, including TypeScript/Python signal parity |
| `pnpm audit --audit-level high` | No known vulnerabilities after pinning a patched `ws` version |
| Risk engine coverage | 100% line, 97.73% branch |
| Trade management coverage | 100% line and branch |
| Embedded PostgreSQL migrations and replayed seed | 1 demo bot and 63 candles after two seed runs. TimescaleDB extension was excluded from this check. |
| `node --import tsx scripts/paper-phase1.mjs` | Produced one entry, one partial close, one stop move and an equity curve |

### Remaining Phase 1 gates

- Docker is unavailable locally. The Compose startup, TimescaleDB hypertable, normalized trade projection and worker polling have not completed their integration run. `node scripts/demo.mjs` checks these on a Docker host.
- Testnet credentials are unavailable. Bybit and OKX permission lookup, sandbox order placement and confirmed fill behavior have unit tests with simulated responses, but no live sandbox run. The worker currently ingests sandbox candles and executes seeded paper bots. Sandbox order execution remains to be wired after testnet validation.
- The Python backtester implements signals, fees, slippage, following-candle entry, a walk-forward split and metrics. Its trade management remains simpler than the execution module. Vectorbt integration and research performance validation remain open.
- Risk settings for the seeded worker bot are fixed demo values. The user-configurable risk model belongs to later phases.

No real exchange credentials were used.

## Phase 2 · Web App and Telegram MVP (implemented, E2E/Lighthouse pending)

Implemented on 2026-12-07:
- Database migration `infra/migrations/003_phase2_web_telegram.sql` (auth columns, session revocation/rotation, `auth_tokens`, `totp_recovery_codes`, `user_risk_settings`, `trade_journal_notes`, `telegram_notification_settings`) and seeded all 4 MVP strategies in `infra/seed/demo.sql`.
- API (`apps/api`): email/password + Google sign-in, email verification, password reset, TOTP 2FA + recovery codes, session rotation/revocation, RBAC (`user`/`admin`), 5-question risk quiz, disclosure tracking, live-unlock gate, exchange connection wizard (`assertTradeOnly` + AES-256-GCM envelope encryption), bots/dashboard/risk/journal/backtest routes, and Telegram bridge (`/telegram/link`, `/telegram/command` with 2FA on `/closeall`).
- Strategies (`packages/strategies`, `services/research`): added capped `grid` (DCA) and `mean_reversion` strategies with Zod schemas, tests, and Python backtester support.
- Web App (`apps/web`): mobile-first, accessible light/dark UI with Dashboard, Onboarding & 2FA, Exchange Connection Wizard, Strategies & Backtest Studio, Risk & Telegram settings, and Trade Journal.
- Telegram Bot (`apps/telegram`): `/help`, `/link`, `/status`, `/positions`, `/pnl`, `/pause`, `/resume`, `/strategies`, `/closeall` (with 2FA), API-key-in-chat rejection, rate limiting, HMAC-signed callbacks, and blocked-chat handling.

Checks observed on 2026-12-07:
- `pnpm exec turbo run lint typecheck test build --concurrency=3`: 40 successful tasks across 10 workspaces.
- `python -m unittest discover -s services/research`: 2 tests passed.
- Remaining Phase 2 gates: Playwright E2E test and Lighthouse accessibility audit (>= 90) against a live running stack.


## Phase 3 · Billing, Commission, and Admin (implemented)

Implemented on 2026-12-09:
- Database migration `infra/migrations/004_phase3_billing_admin.sql` (monthly subscription fields, `billing_webhook_events`, `equity_flows`, SHA-256 hash-chained `commission_ledger` with dual-approval columns, `rebate_attributions`, `reconciliation_events`, `data_requests`) and ADR `docs/adr/0003-hwm-commission-model.md`.
- Monthly subscription plans (`free`, `starter`, `pro`, `elite` across `USD`, `EUR`, `NGN`) with proration, Stripe (HMAC-SHA256) & Paystack (HMAC-SHA512) billing providers, idempotent webhook processing, 7-day grace window, and central `EntitlementService` enforcing bot/exchange/backtest limits and safe downgrade.
- Deposit/withdrawal-neutral High-Water-Mark (HWM) commission ledger with SHA-256 hash chaining (`prev_hash`, `entry_hash`), zero fee on losses/deposits, recovery-window logic, rebate attribution, and reconciliation mismatch audit events.
- 2FA-gated admin routes with dual-approval manual ledger adjustments, user billing/invoice/HWM breakdown page (`/billing`), and legal/GDPR export & deletion endpoints (`/legal`).

Checks observed on 2026-12-09:
- `pnpm exec turbo run lint typecheck test build --concurrency=1`: 44/44 tasks passed across 11 workspaces (including `phase3-billing.test.mjs` and `phase3-hwm.test.mjs` with 50-sequence property invariant).
- `python -m unittest discover -s services/research`: 4/4 tests passed.
- Remaining Phase 3 gates: live Postgres migration replay against Docker (`004_phase3_billing_admin.sql`) and live Stripe/Paystack sandbox webhook credentials.
