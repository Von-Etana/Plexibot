# PHASE 2: Web App and Telegram MVP

You are a principal full-stack engineer building **Plexi Bot**. First read `PLEXI_SPEC.md` and `PROGRESS.md`. Follow section 0 and section 2 throughout. Do this phase only. Phases 0 and 1 are complete.

## Goal
A usable product: users sign up, connect an exchange, run a paper bot, and control and monitor it from the web and Telegram.

## Deliverables

### 1. Authentication and accounts (`apps/api`, `apps/web`)
- Email and password plus Google sign-in, email verification, password reset.
- TOTP 2FA with recovery codes. Sessions with rotation and revocation.
- RBAC (user, admin). Authorisation checks on every route, with tests.

### 2. Onboarding
- Risk quiz (5 questions) mapping to Conservative, Balanced, Aggressive presets.
- Risk disclosure acceptance recorded with timestamp and version.
- Paper mode by default. Live mode unlock requires: completed paper period (configurable), accepted disclosures, 2FA enabled.

### 3. Exchange connection wizard
- Guided steps with exchange-specific instructions for creating trade-only keys with IP whitelisting.
- Permission validation on submit. Reject withdrawal-enabled keys with a clear explanation.
- Keys encrypted on write. Never returned to the client after saving.

### 4. Dashboard and bot control
- Equity curve, open positions, trade history, bot status, daily P&L.
- Strategy page: list, descriptions, param editor (Studio) or preset picker (Autopilot), paper and live toggle.
- Risk settings page with daily loss cap, risk per trade, max open trades, kill switch.
- Trade journal with notes and filters.
- Mobile-first, accessible (keyboard and screen reader), light and dark themes, empty and error states everywhere.

### 5. Telegram bot (`apps/telegram`)
- Account linking via one-time code from the web app. Never accept API keys in chat.
- Alerts: trade opened or closed, partial taken, SL moved, daily summary, drawdown warning, kill-switch events. User-configurable notification settings.
- Commands: `/status /positions /pnl /pause /resume /strategies /closeall /help`. `/closeall` requires confirmation and a 2FA code.
- Rate limiting, signed callback payloads, graceful handling of blocked bots.

### 6. Remaining MVP strategies
Add capped grid or DCA and mean reversion with param schemas, docs, backtests and risk caps. Display warnings for high-risk configurations.

### 7. Backtest UI (Studio)
Run a backtest from the strategy page and view metrics and equity curve.

## Definition of done
Everything in section 13, plus:
- End-to-end test (Playwright): sign up, complete the quiz, connect a testnet exchange, start a paper bot, see a trade appear, receive a Telegram alert (mocked transport), pause from Telegram.
- Auth tests cover: 2FA enforcement, session revocation, cross-user data access attempts (must fail).
- Lighthouse accessibility score of 90 or above on the main pages.

## End of phase
Update `PROGRESS.md`. Summarise, list assumptions and open issues, include screenshots or a demo script. Then STOP.
