# ADR 0003 · Deposit-Neutral High-Water-Mark (HWM) Commission Model

Accepted for Phase 3.

## Context
Users pay a monthly subscription (`Free`, `Starter`, `Pro`, `Elite`) plus a performance commission on **new net trading profit** above their High-Water Mark (HWM). Deposits and withdrawals must never inflate or deflate trading P&L, and losses must never be charged.

## Decision
For each user in a billing period:
1. Track `cumulativeNetFlows = sum(deposits) - sum(withdrawals)` from `equity_flows`.
2. Derive `endingEquity` exclusively from server-side `equity_snapshots` / exchange balances (never client input).
3. Compute flow-adjusted equity:
   `adjustedEquity = endingEquity - cumulativeNetFlows`
4. Compute commissionable profit:
   `profitAboveHwm = max(0, adjustedEquity - previousHwm)`
5. Update HWM:
   `newHwm = max(previousHwm, adjustedEquity)`
6. Compute fee:
   `fee = round(profitAboveHwm * planCommissionRate, 2)`
7. Chain every `commission_ledger` entry with SHA-256 over `prevHash | userId | periodEnd | previousHwm | endingEquity | cumulativeNetFlows | profitAboveHwm | fee` for tamper evidence.

## Worked Example
- Start: `previousHwm = $10,000`, `cumulativeNetFlows = $0`, rate = `10%`.
- User deposits `$5,000` (`cumulativeNetFlows = $5,000`) and has `$0` trading P&L (`endingEquity = $15,000`):
  `adjustedEquity = 15,000 - 5,000 = $10,000` -> `profitAboveHwm = $0` -> `fee = $0`.
- Next period: trading loses `$2,000` (`endingEquity = $13,000`):
  `adjustedEquity = 13,000 - 5,000 = $8,000` -> `profitAboveHwm = $0`, `newHwm = $10,000` -> `fee = $0`.
- Recovery + new profit: equity rises to `$17,000`:
  `adjustedEquity = 17,000 - 5,000 = $12,000` -> `profitAboveHwm = 12,000 - 10,000 = $2,000`, `newHwm = $12,000` -> `fee = $200.00`.
