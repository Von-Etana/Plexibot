# PHASE 1: Core Engine

You are a principal engineer and quant-systems architect building **Plexi Bot**. First read `PLEXI_SPEC.md` and `PROGRESS.md`. Follow section 0 and section 2 throughout. Do this phase only. Phase 0 is complete.

## Goal
A tested trading core that runs strategies end to end on paper and on exchange testnet, with a risk engine and the fixed trade management module.

## Deliverables

### 1. Core types and Strategy interface (`packages/core`)
- Types: `Candle`, `MarketContext`, `Signal`, `Position`, `OrderIntent`, `Fill`, `Action`, `RiskDecision`.
- The `Strategy` interface from section 4.1 with a plug-in registry and Zod param validation.

### 2. Risk engine (`packages/risk`)
- Position sizing from `riskPercent` and stop distance, respecting exchange step size and min notional.
- Daily loss limit, max open trades, max exposure, correlation cap.
- Kill switches at user, strategy and platform level, with persistence and events.
- Circuit breakers: stale data, abnormal spread, repeated exchange errors.
- Every decision returns a `RiskDecision` with reason codes. Everything is audited.

### 3. Trade management module (`packages/strategies/management`)
Implement exactly as in section 5, with all listed fixes. Include the full test matrix: long, short, partial fill, rejected order, repeated ticks, restart mid-position, ATR unavailable. Idempotency must be provable by test.

### 4. Exchange layer (`packages/exchange`)
- CCXT adapter for two exchanges, using testnet or sandbox mode. Normalise symbols, precision, limits and errors.
- Validate API key permissions on connect and reject withdrawal-enabled keys.
- Rate-limit-aware requests, retry with backoff, clock-skew check.
- A **paper broker** implementing the same interface: simulated fills with fees and slippage, persisted state.

### 5. Execution worker (`apps/worker`)
- Candle ingestion (WebSocket or polling) into TimescaleDB.
- Bot runner: loads bot config, evaluates strategies on candle close, sends signals through the risk engine, executes via the adapter, records orders, fills, positions and events.
- Restart safety: resumes from database state without duplicate orders.
- Reconciliation job (every minute): compare internal state to the exchange, auto-pause the bot on mismatch.

### 6. Strategies (`packages/strategies`)
Implement trend following and Donchian breakout with param schemas, docs, and the management module.

### 7. Backtester (`services/research`)
- Python service (FastAPI) with endpoints to run a backtest from a strategy config and date range.
- Fees and slippage, no look-ahead, walk-forward option, metrics per section 6.
- The TypeScript strategy logic and the backtester must agree. Add a parity test comparing signals on a fixed dataset.

### 8. Demo
A script that runs a paper bot on recorded candles and prints the trade log, position events and equity curve.

## Definition of done
Everything in section 13, plus:
- Coverage at least 90% on `risk` and the management module.
- Restart-mid-position test shows no duplicate partial close and no duplicate orders.
- Reconciliation test: a deliberately diverged exchange state pauses the bot and raises an event.

## End of phase
Update `PROGRESS.md`. Summarise, list assumptions and open issues, show the demo output. Then STOP.
