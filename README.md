# Plexi Bot

Phase 0 establishes the local paper environment. The API exposes health and dependency readiness. The database starts with one synthetic exchange account and 63 one-minute candles.

Phase 1 adds a paper execution runner, risk checks, EMA and Donchian signals, position management, and a research backtest endpoint. To run the deterministic paper scenario without Docker, install dependencies and run `node --import tsx scripts/paper-phase1.mjs`. It prints orders, position events and an equity curve. The Compose worker polls the seeded paper bot every minute and stores its runtime and relational trade records in PostgreSQL.

## Run the foundation demo

Install Docker with Compose v2 and Node.js 24. From the repository root run:

```sh
docker compose up -d --build
node scripts/demo.mjs
```

Open http://localhost:3000. Inspect the API at http://localhost:3001/ready. The first startup downloads container images and dependencies. The demo checks each service, repeats database initialization, and checks the resulting demo records.

For local TypeScript development, install pnpm 11.25.0 and run `pnpm install --frozen-lockfile`. Use `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`.

See [local operations](docs/runbooks/local-dev.md), [architecture](docs/adr/0001-architecture.md), [schema](infra/migrations/001_foundations.sql), and [phase status](PROGRESS.md).
