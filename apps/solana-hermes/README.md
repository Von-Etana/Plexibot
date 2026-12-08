# `@plexi/solana-hermes` — Dual-Bot Hermes 4 Solana Auto-Trading System

Two independent Solana meme coin auto-trading bots powered exclusively by **NousResearch Hermes 4** (`<tool_call>` XML format, compatible with Hermes 3/4) and **GMGN MCP** (with Jupiter v6 fallback).

| Bot | Strategy | Base Stake | Hard Cap | TP / SL | Daily Loss Limit | Min SOL |
|---|---|---|---|---|---|---|
| **Bot A (`mgale:`)** | Hermes Martingale | 10% (`1x -> 2x -> 4x`) | 40% | `+35% / -30%` | `-50%` | `1.0 SOL` |
| **Bot B (`sniper:`)** | Hermes Sniper | Flat 10% | 15% | `+30% / -30%` | `-40%` | `1.0 SOL` |

## Hermes Setup
- **Hosted (Nous Portal / Together AI)**: Set `HERMES_BASE_URL=https://inference-api.nousresearch.com/v1` and `HERMES_MODEL=NousResearch/Hermes-4-70B`.
- **Local (Ollama)**: Run `ollama pull hermes4:14b` (or `hermes3:8b`), set `HERMES_BASE_URL=http://localhost:11434/v1` and `HERMES_API_KEY=ollama`.

## Running
```bash
pnpm --filter @plexi/solana-hermes start:martingale
pnpm --filter @plexi/solana-hermes start:sniper
pnpm --filter @plexi/solana-hermes start:both
```

> **Safety Warning**: Memecoin trading carries extreme volatility and total loss risk. Always test with dedicated, isolated wallets and never exceed the `1.0 SOL` minimum operating reserve.
