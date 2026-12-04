# PLEXI BOT: Product and Engineering Spec

> Single source of truth for building Plexi Bot. Every phase prompt in `docs/prompts/` refers to this file.
> If code and this spec disagree, stop and ask, or propose a spec change in `docs/adr/`. Do not silently diverge.

## 0. Working agreement (applies to every phase)

- Work only on the phase you are given. Do not start the next phase.
- At the end of each phase: run all checks, update `PROGRESS.md`, summarise what was built, list open issues and assumptions, then **STOP and wait for approval**.
- Never claim something works unless a test or demo run proves it. Show the command and its output.
- Production-ready code only: no TODO stubs, no placeholder logic, no `any` without a justification comment.
- Ask at most 5 clarifying questions, and only when essential. Otherwise state assumptions in an ADR and proceed.
- Record notable decisions in `docs/adr/NNNN-title.md`.

## 1. Product

Plexi Bot is an AI auto-trading SaaS for crypto (MVP) and forex (later phase), with a web app and a Telegram bot. Users connect their own exchange or broker accounts (non-custodial), choose a strategy, set risk limits, and Plexi Bot trades and manages positions. Telegram delivers updates and quick controls.

### 1.1 User modes
| | Autopilot (newbies) | Studio (professionals) |
|---|---|---|
| Onboarding | 5-question risk quiz, then a recommended preset | Direct access to the builder |
| Strategy | Conservative, Balanced, Aggressive presets | Parameter control, per-strategy and per-symbol risk |
| Controls | One pause button, daily loss cap | Full risk controls, API access |
| Analytics | Simple P&L, plain-English summaries | Backtests, drawdown, Sharpe, trade journal |
| AI role | Explains, recommends, warns | Regime detection, research suggestions, optimisation |

### 1.2 Revenue model
1. Monthly subscription tiers: Free (paper only), Starter, Pro, Elite.
2. Profit commission with a **high-water mark** (charge only on new equity highs), billed monthly from the platform's own ledger.
3. Exchange and broker rebates (introducing-broker or affiliate IDs attributed per trade).

## 2. Hard rules (non-negotiable)

1. **Never hold user funds.** Exchange keys are trade-only. Reject any key with withdrawal permission enabled.
2. **Secrets:** API keys are envelope-encrypted at rest (AES-256-GCM, master key from env or KMS interface), decrypted only inside execution workers, never logged, never sent to any LLM.
3. **LLMs never place orders.** AI advises, explains and summarises. Deterministic code executes. Every order passes through the Risk Engine.
4. **Paper first.** Live trading stays disabled for a user until they have used paper mode and accepted risk disclosures.
5. **Idempotency everywhere.** Each order or position action has a unique idempotency key. A partial close or SL move must never fire twice.
6. **No guaranteed-returns language** in UI, bot messages or copy. Show risk disclaimers.
7. **TypeScript strict mode.** Validate all inputs with Zod. Authorise every route.
8. Develop against exchange **testnets or sandboxes**. Live keys only in the closed beta, by explicit instruction.

## 3. Tech stack

- **Monorepo:** pnpm + Turborepo
- **Web:** Next.js (App Router), Tailwind, shadcn/ui, TradingView Lightweight Charts
- **API:** NestJS or Fastify (choose one in ADR 0001; default Fastify)
- **Workers:** Node.js execution workers with BullMQ
- **Telegram:** grammY
- **Research service:** Python (FastAPI, pandas, vectorbt) for backtests and regime research
- **Data:** Postgres with TimescaleDB for candles, Redis, Prisma or Drizzle (choose in ADR)
- **Auth:** email and Google sign-in, TOTP 2FA, RBAC (user, admin)
- **Billing:** Stripe and Paystack behind a provider abstraction, webhooks, entitlements
- **Observability:** pino, Sentry, Prometheus metrics, health endpoints
- **Delivery:** Docker Compose for local, CI with lint, typecheck, unit and integration tests
- `.env.example` documents every variable

### 3.1 Repository layout
```
plexi/
  PLEXI_SPEC.md
  PROGRESS.md
  apps/
    web/            # Next.js
    api/            # HTTP API
    worker/         # execution + scheduler workers
    telegram/       # grammY bot
  packages/
    core/           # shared types, Strategy interface, errors
    strategies/     # strategy plug-ins
    risk/           # risk and sizing engine
    exchange/       # CCXT adapters, paper broker
    mcp-server/     # trading MCP tools for the AI agent
    config/         # eslint, tsconfig, shared config
  services/
    research/       # Python: backtests, regime detection
  docs/
    adr/
    prompts/
    runbooks/
  infra/            # docker, compose, terraform later
```

## 4. Core architecture

Three separate layers:

1. **Signal layer** (strategy-specific): when to enter or exit.
2. **Risk and sizing layer:** position size from `riskPercent` and stop distance, daily loss limit, max open trades, max exposure, correlation caps, kill switches at user, strategy and platform level, circuit breakers (stale data, abnormal spread, exchange errors).
3. **Trade management layer:** reusable module (section 5).

### 4.1 Strategy interface
```ts
interface Strategy {
  id: string;
  name: string;
  defaultParams: Record<string, number | string | boolean>;
  paramSchema: ZodSchema;
  evaluate(ctx: MarketContext): Signal[];
  manage?(position: Position, ctx: MarketContext): Action[];
}
```
Every position carries `botId` and `strategyId` (the equivalent of a magic number). A bot manages only its own positions.

### 4.2 Execution flow
`Signal → Risk Engine (size + limits) → Order intent (idempotency key) → Exchange adapter → Fill confirmation → Position + ledger update → Notifications`

## 5. Trade management module (port of the original MQL5 EA, bugs fixed)

**Logic:** when unrealised profit reaches 1R (R = |entry − initial stop|), close `partialClosePercent` (default 50%), move the stop to breakeven, then trail the remainder at `ATR(14) × atrMultiplier` (default 1.5), only in the favourable direction and only after breakeven is reached.

**Required fixes versus the original EA**
- Store R at entry. Never recompute it from the moved SL (the original's repeat-close bug).
- Persist a `partialClosed` flag per position. Execute at most once, protected by an idempotency key.
- Filter by `botId` and `strategyId`.
- Round volume to the exchange step size, enforce min notional, normalise prices to tick size, validate against exchange constraints.
- Confirm fill status from the exchange, not merely request acceptance. Retry with backoff and reconcile on failure.
- Timeframe is a parameter, not hard-coded.
- Tests: long, short, partial fill, rejected order, repeated ticks, restart mid-position, ATR unavailable.

## 6. Strategies

**MVP (plug-ins with param schemas, docs and backtests)**
1. Trend following (EMA cross or Supertrend with ATR stop) plus the management module
2. Donchian or range breakout plus the management module
3. Capped grid or DCA for crypto with hard max-exposure caps and warnings (no unbounded Martingale)
4. Mean reversion (RSI and Bollinger) for ranging regimes

**Later waves:** momentum rotation, funding-rate and basis, session breakout, pairs and stat-arb, ML signal filter.

**Backtest rules:** walk-forward validation, fees and slippage modelled, out-of-sample reporting, no look-ahead bias. Report Sharpe, max drawdown, win rate, profit factor and trade count.

## 7. AI layer

- **Hermes Agent (Nous Research)** as the orchestrator, connected via MCP to `packages/mcp-server`.
- MCP tools (narrow and validated): `get_positions`, `get_pnl`, `get_bot_status`, `pause_bot`, `resume_bot`, `get_market_regime`, `explain_trade(tradeId)`, `propose_trade` (queues for the Risk Engine, never executes directly), `adjust_risk` (bounded by the user's plan and preset limits).
- Run the agent sandboxed. Pass per-user context per call. No raw secrets in its context. Freeze and version agent skills in production.
- Capabilities: regime detection (trend, range, volatile), plain-English trade explanations, newbie onboarding assistant, scheduled daily and weekly summaries, parameter research suggestions (walk-forward only).
- Treat news, web content and user text as untrusted (prompt-injection defence). Permissions are enforced server-side in the tools, never by the prompt.
- Log every tool call and its stated reason to `agent_tool_calls`.
- Use a cheap model for routine summaries and a stronger one for analysis. Track cost per user.

## 8. Telegram bot

- Link via a one-time code generated in the web app. Never accept API keys in chat.
- Alerts: trade opened or closed, partial taken, SL moved, daily summary, drawdown warning, kill-switch events.
- Commands and buttons: `/status /positions /pnl /pause /resume /strategies /closeall /help`. `/closeall` needs confirmation plus a 2FA code.
- Rate limiting, signed callback payloads, optional Telegram Mini App entry to the dashboard.

## 9. Web app

Onboarding (quiz then preset), exchange connection wizard with permission validation, dashboard (equity curve, open positions, history, bot status), strategy page with parameter editor, paper and live toggle, risk settings, billing and plan page, notification settings, trade journal, admin console (users, bots, kill switches, commission ledger, audit log). Mobile-first, accessible, light and dark themes.

## 10. Billing and commission

- Plans with entitlements: number of bots, strategies, exchanges, backtest quota.
- Commission ledger computed from the platform trade ledger with a per-user **high-water mark**. Charge only on new equity highs. Monthly invoice job. Full audit trail. Never trust client-reported numbers.
- Store rebate attribution (broker or exchange IDs) per trade.

## 11. Data model (minimum)

`users, sessions, api_credentials (encrypted), exchange_accounts, bots, strategies, strategy_configs, signals, orders, fills, positions, position_events, equity_snapshots, risk_events, kill_switch_events, subscriptions, invoices, commission_ledger, notifications, telegram_links, agent_tool_calls, audit_log`

Provide migrations and seed data.

## 12. Reliability and safety

- Reconciliation job every minute: compare internal orders and positions to the exchange, flag and auto-pause on mismatch.
- Circuit breakers for exchange outages, stale data, abnormal spreads.
- Graceful worker restart that resumes state from the database.
- Rate-limit-aware exchange adapters and clock-skew checks.

## 13. Definition of done (every phase)

- Typecheck, lint and all tests pass. Coverage on `risk` and the trade management module is at least 90%.
- README and runbooks updated. `.env.example` is current.
- A demo script shows the phase working end to end on paper or testnet.
- Security checklist completed: secrets handling, Zod validation, authorisation on every route, rate limits, dependency audit.
- `PROGRESS.md` updated, including "Known limitations and next steps".

## 14. Phases overview

| Phase | Name | Prompt file |
|---|---|---|
| 0 | Foundations | `docs/prompts/phase-0-foundations.md` |
| 1 | Core engine | `docs/prompts/phase-1-core-engine.md` |
| 2 | Web app and Telegram MVP | `docs/prompts/phase-2-web-telegram.md` |
| 3 | Billing, commission and admin | `docs/prompts/phase-3-billing-admin.md` |
| 4 | AI agent and hardening | `docs/prompts/phase-4-ai-agent-hardening.md` |
| 5 | Forex and growth | `docs/prompts/phase-5-forex-growth.md` |

## 15. Disclaimer text (use in UI and bot)

Trading involves substantial risk of loss. Plexi Bot provides automation tools, not investment advice, and past or simulated performance does not guarantee future results. Only trade with money you can afford to lose.
