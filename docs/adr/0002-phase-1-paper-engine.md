# ADR 0002 · Paper engine and sandbox boundary

The Phase 1 paper runner persists a bot's execution state as one PostgreSQL JSON record under a transaction and advisory lock. Signals, orders, fills, positions, risk decisions and equity observations advance with normalized table projections in the same transaction. This keeps restart and repeated candle processing idempotent. A reconciliation mismatch pauses the relational bot record and records a risk event.

The seeded account is synthetic and uses fixed venue filters, risk settings and cash. The worker reads historical candles from TimescaleDB every minute. The CLI demo uses a deterministic memory store to show trade management without Docker. Neither path takes user funds or real credentials.

The sandbox adapter accepts only Bybit and OKX, checks an exchange response for trade permission with withdrawal disabled, and checks clock skew. An unavailable permission endpoint causes connection to fail. Order placement requires an approved risk decision, waits for a closed order with confirmed fill quantity, and treats ambiguous status as a reconciliation incident. Eligible sandbox credentials are decrypted only in the worker for candle ingestion. Sandbox order execution will be wired to the worker after a live testnet integration run confirms exchange behavior.

The research backtester reproduces the TypeScript EMA, Donchian and ATR signal formulas and enters at the following candle's open. A train/test split reports metrics independently. Its result is a research report, not an execution instruction.

The Bybit key inspection contract is documented in [Bybit API key information](https://bybit-exchange.github.io/docs/v5/user/apikey-info). The OKX account response includes the requesting key's permissions in [OKX account configuration](https://www.okx.com/docs-v5/en/).
