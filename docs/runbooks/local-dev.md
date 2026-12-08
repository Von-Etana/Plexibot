# Local operations

Start with `docker compose up -d --build`. Run `node scripts/demo.mjs` against the local demo database. Use `docker compose watch` during application edits. Use `docker compose ps -a` for service status and `docker compose logs api migrate` to investigate startup failures. An exit code of zero is expected for init-secret and migrate. Stop with `docker compose down` to preserve the database and password volume.

The liveness endpoint checks the API process. Readiness checks Redis and the installed PostgreSQL schema version. Both probes are public on the local interface. Database and Redis ports are internal. Worker, Telegram and research expose internal health probes.

SQL migrations run transactionally under an advisory lock. Add a new version in infra/apply.sql for schema changes. Seed rows have deterministic identities. Keep the pgdata and secrets volumes together when copying local state.

For Python tests install the research requirements plus httpx, then run `python -m unittest discover -s services/research`. For Node checks run the four scripts in the README, followed by `pnpm audit --audit-level high`.

The worker loads paper bots and ordered candles from PostgreSQL. It stores execution state in `paper_runtime.state` and projects signals, orders, fills, positions, events, audits and equity snapshots within the same transaction. A reconciliation mismatch pauses the bot in `bots` and creates a `risk_events` entry. The research service accepts `POST /backtest` with completed candles, a strategy, parameters and date range. `walk_forward_split` requests separate training and test metrics. The exchange adapter accepts Bybit and OKX sandbox credentials inside a worker process and rejects missing or withdrawal-enabled permissions. The worker decrypts eligible sandbox credentials only while polling completed candles into TimescaleDB. A failed sandbox permission lookup keeps that connection disabled.

## Security review

API configuration is parsed with Zod. Probe responses reveal only service status. Request IDs are server-generated and request logging omits URLs, headers and bodies. Fastify limits requests per IP. No user-facing or trading endpoints are active. Credential cryptography has tests for tampering, wrong keys, account binding and rewrapping. The local database password is generated at startup and stored in its own Docker volume. The compose database role is intended for local development only.
