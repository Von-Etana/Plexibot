# PHASE 0: Foundations

You are a principal engineer building **Plexi Bot**. First read `PLEXI_SPEC.md` and `PROGRESS.md` fully. Follow section 0 (working agreement) and section 2 (hard rules) throughout. Do this phase only.

## Goal
A clean, runnable monorepo skeleton with CI, database schema, configuration, and an architecture decision record, ready for the core engine.

## Before coding, output
1. The repository tree you will create.
2. The full database schema (tables, columns, types, indexes, relations) for the minimum data model in section 11.
3. ADR 0001 listing key decisions and assumptions (API framework, ORM, queue, auth approach, encryption design).
Wait for no approval unless you have essential questions. State assumptions and proceed.

## Deliverables
- pnpm + Turborepo monorepo with the layout in section 3.1. Every app and package has a working `build`, `lint`, `typecheck` and `test` script, even if minimal.
- Shared tooling: strict `tsconfig`, ESLint, Prettier, commit hooks, `.editorconfig`.
- Docker Compose: Postgres (with TimescaleDB), Redis, and the apps in dev mode. One command (`pnpm dev` or `docker compose up`) starts everything.
- Database: migrations for the full schema, seed script with demo data (a demo user, a paper exchange account, sample candles).
- Config: typed, validated env loading (Zod). `.env.example` documents every variable.
- Crypto utility in `packages/core`: envelope encryption (AES-256-GCM) with a `KeyProvider` interface (env-based implementation now, KMS later), plus tests. Include key rotation support design.
- API skeleton: health and readiness endpoints, request logging with pino, error handling, request IDs, rate-limit middleware.
- CI (GitHub Actions): install, lint, typecheck, test, build, and dependency audit on every pull request.
- Docs: `README.md` (setup in under 10 minutes), `docs/runbooks/local-dev.md`, `docs/adr/0001-architecture.md`.

## Constraints
- No business logic yet beyond the crypto utility and the skeleton.
- No secrets committed. No real exchange keys anywhere.

## Definition of done
Everything in section 13 of the spec, plus:
- `docker compose up` brings the stack up from a clean clone.
- Migrations and seed run cleanly from scratch and are repeatable.
- Encryption tests pass: round trip, tamper detection, wrong key fails, key rotation.

## End of phase
Update `PROGRESS.md`. Summarise what was built, assumptions, open issues, and how to run the demo. Then STOP.
