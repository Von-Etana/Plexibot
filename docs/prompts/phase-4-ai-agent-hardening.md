# PHASE 4: AI Agent and Hardening

You are a principal engineer building **Plexi Bot**. First read `PLEXI_SPEC.md` and `PROGRESS.md`. Follow section 0 and section 2 throughout, especially rule 3 (LLMs never place orders). Do this phase only. Phases 0 to 3 are complete.

## Goal
Add the AI layer (Hermes Agent orchestrator via MCP) safely, then harden the platform for a closed beta.

## Deliverables

### 1. Trading MCP server (`packages/mcp-server`)
Tools per section 7: `get_positions`, `get_pnl`, `get_bot_status`, `pause_bot`, `resume_bot`, `get_market_regime`, `explain_trade`, `propose_trade`, `adjust_risk`.
- Strict Zod input and output schemas. Per-call user context and authorisation enforced server-side.
- `propose_trade` only queues an intent for the Risk Engine. It can never execute.
- `adjust_risk` is bounded by plan limits and the user's preset, and cannot loosen the platform kill switches.
- Every call logged to `agent_tool_calls` with the stated reason, inputs, outputs and decision.
- Tests: unauthorised access, cross-user access, out-of-bounds parameters, prompt-injection attempts in tool arguments.

### 2. Hermes Agent integration
- Run Hermes Agent sandboxed (container, no access to secrets or the host). Connect it to the MCP server. Document the deployment and the provider or model configuration (cheap model for routine tasks, stronger model for analysis).
- Skills are versioned in the repo and frozen in production. Any skill change goes through review and paper-trading validation.
- Features: trade explanations ("why did the bot close half?"), newbie assistant in web and Telegram, scheduled daily and weekly summaries, market regime reports.
- Track token usage and cost per user. Enforce per-plan AI quotas.

### 3. Regime detection
In `services/research`: classify trend, range and volatile regimes (rule-based baseline, then an ML model with walk-forward validation). Expose via API and the MCP tool. Strategy auto-enable or disable by regime is **opt-in** and always passes through the Risk Engine.

### 4. Prompt-injection and abuse defences
- Treat news, web content, Telegram messages and trade notes as untrusted. Strip or fence them in prompts.
- Output filter: no financial promises, no instructions to disable safeguards.
- Red-team test suite with at least 30 adversarial cases. All must be blocked or neutralised.

### 5. Security hardening
- Threat model document (STRIDE) for keys, billing, admin, agent and Telegram.
- Dependency audit, SAST in CI, secret scanning, security headers, CSRF protection, strict CORS.
- Rate limiting and abuse detection on auth, Telegram and API.
- Backup and restore procedure tested. Key rotation procedure tested.

### 6. Reliability and performance
- Load test: simulate 500 bots on paper with realistic candle load. Report throughput, latency, queue depth.
- Chaos tests: kill workers mid-order, drop exchange connections, delay webhooks. System must recover with no duplicate orders and correct state.
- Observability: dashboards and alerts for order failures, reconciliation mismatches, queue lag, error rate, AI cost.
- Runbooks: incident response, exchange outage, mass kill switch, key leak response.

### 7. Beta readiness
Feature flags, invite codes, beta user caps, feedback widget, a status page, and an external security review checklist ready to hand to a reviewer.

## Definition of done
Everything in section 13, plus:
- The agent demonstrably cannot place an order, read a secret, or exceed a user's limits (tests prove each).
- Chaos and load test reports are committed in `docs/reports/`.
- Threat model and runbooks are committed in `docs/`.

## End of phase
Update `PROGRESS.md`. Summarise, list assumptions and open issues. Provide a go or no-go checklist for the closed beta. Then STOP.
