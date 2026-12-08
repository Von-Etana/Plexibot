import type { BotConfig, ExitCheckResult, StakeResult } from '../types/index.js';

/**
 * Flat 10% stake engine (capped at 15%) with -40% daily loss limit for Bot B (Sniper).
 */
export class SniperStakeEngine {
  private dayDate = '';
  private openingBalanceUsd = 0;

  constructor(private readonly config: BotConfig) {}

  /**
   * Records the opening wallet balance for today's daily loss limit check.
   */
  initDaySnapshot(balanceUsd: number): void {
    this.dayDate = new Date().toISOString().slice(0, 10);
    this.openingBalanceUsd = balanceUsd;
  }

  private checkDailyLossLimit(currentUsd: number): string | null {
    const today = new Date().toISOString().slice(0, 10);
    if (this.dayDate !== today || this.openingBalanceUsd <= 0) {
      this.initDaySnapshot(currentUsd);
      return null;
    }
    const drawdownPct =
      ((this.openingBalanceUsd - currentUsd) / this.openingBalanceUsd) * 100;
    if (drawdownPct >= this.config.trade.dailyLossLimitPercent) {
      return `Daily loss limit breached (${drawdownPct.toFixed(1)}% >= ${this.config.trade.dailyLossLimitPercent}%)`;
    }
    return null;
  }

  /**
   * Computes a flat 10% stake (capped at 15%), halting below 1.0 SOL or on daily loss breach.
   */
  calculate(
    walletTotalUsd: number,
    solBalance = this.config.minBalanceSol,
  ): StakeResult {
    if (solBalance < this.config.minBalanceSol) {
      return {
        stake_usd: 0,
        stake_percent: 0,
        multiplier: 1,
        loss_streak: 0,
        capped_by_hard_limit: false,
        halted: true,
        halt_reason: `Wallet SOL balance (${solBalance.toFixed(3)} SOL) below minimum ${this.config.minBalanceSol} SOL`,
      };
    }

    const dailyHalt = this.checkDailyLossLimit(walletTotalUsd);
    if (dailyHalt) {
      return {
        stake_usd: 0,
        stake_percent: 0,
        multiplier: 1,
        loss_streak: 0,
        capped_by_hard_limit: false,
        halted: true,
        halt_reason: dailyHalt,
      };
    }

    const raw = walletTotalUsd * this.config.trade.baseStakePercent;
    const hardCap = walletTotalUsd * this.config.trade.hardCapPercent;
    const capped = raw > hardCap;
    const stake = Number(Math.min(raw, hardCap).toFixed(2));

    if (stake < 1) {
      return {
        stake_usd: 0,
        stake_percent: 0,
        multiplier: 1,
        loss_streak: 0,
        capped_by_hard_limit: capped,
        halted: true,
        halt_reason: 'Calculated stake below $1 minimum',
      };
    }

    return {
      stake_usd: stake,
      stake_percent: Number(((stake / walletTotalUsd) * 100).toFixed(2)),
      multiplier: 1,
      loss_streak: 0,
      capped_by_hard_limit: capped,
      halted: false,
    };
  }

  /**
   * Returns Take-Profit (+30%) and Stop-Loss (-30%) price targets from entry.
   */
  exitTargets(entryPrice: number): { takeProfitPrice: number; stopLossPrice: number } {
    return {
      takeProfitPrice: entryPrice * (1 + this.config.trade.takeProfitPercent / 100),
      stopLossPrice: entryPrice * (1 - this.config.trade.stopLossPercent / 100),
    };
  }

  /**
   * Evaluates whether currentPrice triggers Take-Profit or Stop-Loss exit.
   */
  checkExitCondition(
    entryPrice: number,
    currentPrice: number,
    entryAmountUsd = 0,
  ): ExitCheckResult {
    const pnlPercent = ((currentPrice - entryPrice) / entryPrice) * 100;
    const pnlUsd = entryAmountUsd * (pnlPercent / 100);
    if (pnlPercent >= this.config.trade.takeProfitPercent) {
      return { shouldExit: true, reason: 'TAKE_PROFIT', pnlPercent, pnlUsd };
    }
    if (pnlPercent <= -this.config.trade.stopLossPercent) {
      return { shouldExit: true, reason: 'STOP_LOSS', pnlPercent, pnlUsd };
    }
    return { shouldExit: false, pnlPercent, pnlUsd };
  }
}
