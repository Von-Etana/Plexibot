# ADR 0001 · Foundation architecture

Accepted for Phase 0. Fastify provides request IDs, Pino logging and rate limiting. A pnpm workspace and Turbo share strict TypeScript checks. The Next.js App Router serves the web entry point. Python research runs separately with FastAPI. Worker and Telegram processes expose only health checks until their respective phases.

PostgreSQL is the system of record. The migration defines numeric monetary fields, unique action keys, owner-aware foreign keys and a TimescaleDB hypertable. SQL owns migrations and Drizzle provides typed query construction. Redis will back BullMQ jobs. Workers must reconcile durable order records after restarts.

Phase 2 will add email and Google login, server-side session token hashes, TOTP and user/admin roles. Every business route will check session ownership and entitlement. The foundation exposes public probes and local paper-mode information.

Encrypt each credential with a fresh 256-bit data key. Authenticate the account identifier as associated data. Wrap each data key with a separately versioned AES-256-GCM key. The execution worker will receive the keyring through its environment or a KMS provider. For rotation, deploy the old and new keys, switch the active key ID, atomically compare and replace each old envelope with its rewrapped version, verify counts and retain retired keys through the backup retention window. Only the worker may unwrap stored credentials.

## Dashboard direction

Use the [Dashboard/KJ frame](https://www.figma.com/design/Gn322NiZfRiU8eK77veID4/?node-id=1-1344) and [Portfolio/KJ frame](https://www.figma.com/design/Gn322NiZfRiU8eK77veID4/?node-id=1-173) as visual references in Phase 2. Adapt the desktop navigation and portfolio hierarchy for mobile, with paper mode and bot status visible alongside equity and positions.
