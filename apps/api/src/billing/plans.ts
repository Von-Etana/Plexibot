export type PlanId = 'free' | 'starter' | 'pro' | 'elite';
export type BillingCurrency = 'USD' | 'EUR' | 'NGN';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  interval: 'monthly';
  monthlyPrice: Record<BillingCurrency, number>;
  commissionRate: number;
  entitlements: {
    maxBots: number;
    maxStrategies: number;
    maxExchanges: number;
    dailyBacktestQuota: number;
    studioEnabled: boolean;
    liveTradingEnabled: boolean;
  };
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free (Paper Only)',
    interval: 'monthly',
    monthlyPrice: { USD: 0, EUR: 0, NGN: 0 },
    commissionRate: 0,
    entitlements: {
      maxBots: 1,
      maxStrategies: 2,
      maxExchanges: 1,
      dailyBacktestQuota: 5,
      studioEnabled: false,
      liveTradingEnabled: false,
    },
  },
  starter: {
    id: 'starter',
    name: 'Starter Monthly',
    interval: 'monthly',
    monthlyPrice: { USD: 29, EUR: 27, NGN: 45000 },
    commissionRate: 0.15,
    entitlements: {
      maxBots: 3,
      maxStrategies: 4,
      maxExchanges: 2,
      dailyBacktestQuota: 25,
      studioEnabled: true,
      liveTradingEnabled: true,
    },
  },
  pro: {
    id: 'pro',
    name: 'Pro Monthly',
    interval: 'monthly',
    monthlyPrice: { USD: 79, EUR: 73, NGN: 120000 },
    commissionRate: 0.1,
    entitlements: {
      maxBots: 10,
      maxStrategies: 10,
      maxExchanges: 5,
      dailyBacktestQuota: 200,
      studioEnabled: true,
      liveTradingEnabled: true,
    },
  },
  elite: {
    id: 'elite',
    name: 'Elite Monthly',
    interval: 'monthly',
    monthlyPrice: { USD: 199, EUR: 185, NGN: 300000 },
    commissionRate: 0.05,
    entitlements: {
      maxBots: 50,
      maxStrategies: 20,
      maxExchanges: 20,
      dailyBacktestQuota: 1000,
      studioEnabled: true,
      liveTradingEnabled: true,
    },
  },
};

export function getPlan(planId: string): PlanDefinition {
  if (planId in PLANS) return PLANS[planId as PlanId];
  return PLANS.free;
}

export function calculateProrationAmount(
  fromPlan: PlanId,
  toPlan: PlanId,
  currency: BillingCurrency,
  remainingRatio: number,
): number {
  const ratio = Math.max(0, Math.min(1, remainingRatio));
  const diff =
    PLANS[toPlan].monthlyPrice[currency] - PLANS[fromPlan].monthlyPrice[currency];
  return Number((Math.max(0, diff) * ratio).toFixed(2));
}
