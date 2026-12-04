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

Phases 1 through 5 await owner approval. No exchange credentials are required for the foundation demo.
