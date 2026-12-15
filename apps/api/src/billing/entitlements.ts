import type { ApiStore } from '../store.js';
import { getPlan, type PlanId } from './plans.js';

export interface EntitlementCheckResult {
  allowed: boolean;
  reason?: string;
  plan: PlanId;
}

/**
 * Central entitlement enforcement across API, worker, and Telegram.
 */
export class EntitlementService {
  constructor(private readonly store: ApiStore) {}

  async getEffectivePlan(userId: string): Promise<PlanId> {
    const sub = await this.store.getActiveSubscription(userId);
    if (!sub) return 'free';
    if ((sub.status === 'active' || sub.status === 'trialing') && sub.currentPeriodEnd > new Date()) {
      return getPlan(sub.plan).id;
    }
    if (sub.status === 'canceled' && sub.cancelAtPeriodEnd && sub.currentPeriodEnd > new Date()) {
      return getPlan(sub.plan).id;
    }
    if (sub.status === 'past_due' && sub.graceUntil && sub.graceUntil > new Date()) {
      return getPlan(sub.plan).id;
    }
    return 'free';
  }

  async canCreateBot(userId: string, mode: 'paper' | 'sandbox'): Promise<EntitlementCheckResult> {
    const planId = await this.getEffectivePlan(userId);
    const plan = getPlan(planId);
    if (mode !== 'paper' && !plan.entitlements.liveTradingEnabled) {
      return {
        allowed: false,
        plan: planId,
        reason: 'Free monthly plan is paper-only; upgrade to Starter or higher for live/sandbox bots',
      };
    }
    const bots = await this.store.listBots(userId);
    if (bots.length >= plan.entitlements.maxBots) {
      return {
        allowed: false,
        plan: planId,
        reason: `Bot limit reached (${bots.length}/${plan.entitlements.maxBots} on ${plan.name})`,
      };
    }
    return { allowed: true, plan: planId };
  }

  async canConnectExchange(userId: string): Promise<EntitlementCheckResult> {
    const planId = await this.getEffectivePlan(userId);
    const plan = getPlan(planId);
    const accounts = await this.store.listExchangeAccounts(userId);
    const externalAccounts = accounts.filter((a) => a.mode !== 'paper');
    if (externalAccounts.length >= plan.entitlements.maxExchanges) {
      return {
        allowed: false,
        plan: planId,
        reason: `Exchange limit reached (${externalAccounts.length}/${plan.entitlements.maxExchanges} on ${plan.name})`,
      };
    }
    return { allowed: true, plan: planId };
  }

  async canRunBacktest(userId: string): Promise<EntitlementCheckResult> {
    const planId = await this.getEffectivePlan(userId);
    const plan = getPlan(planId);
    const count = await this.store.getDailyBacktestCount(userId);
    if (count >= plan.entitlements.dailyBacktestQuota) {
      return {
        allowed: false,
        plan: planId,
        reason: `Daily backtest quota reached (${count}/${plan.entitlements.dailyBacktestQuota})`,
      };
    }
    return { allowed: true, plan: planId };
  }

  /**
   * Downgrade behavior: pauses excess bots safely and NEVER silently closes open positions.
   */
  async enforceDowngrade(userId: string, targetPlan: PlanId): Promise<number> {
    const plan = getPlan(targetPlan);
    const bots = await this.store.listBots(userId);
    let pausedCount = 0;
    const running = bots.filter((b) => b.status === 'running');
    const excess = Math.max(0, running.length - plan.entitlements.maxBots);

    for (let i = 0; i < running.length; i++) {
      const bot = running[i];
      const shouldPause =
        i < excess || (bot.mode !== 'paper' && !plan.entitlements.liveTradingEnabled);
      if (shouldPause) {
        await this.store.updateBotStatus(userId, bot.id, 'paused');
        pausedCount++;
      }
    }

    if (pausedCount > 0) {
      await this.store.recordAuditLog({
        userId,
        action: 'DOWNGRADE_PAUSE_EXCESS_BOTS',
        details: { targetPlan, pausedCount, positionsPreserved: true },
      });
    }
    return pausedCount;
  }
}
