import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  calculateProrationAmount,
  PLANS,
  type BillingCurrency,
  type PlanId,
} from './plans.js';

export type BillingProviderName = 'stripe' | 'paystack';

export interface CheckoutSessionResult {
  provider: BillingProviderName;
  externalId: string;
  checkoutUrl: string;
  amount: number;
  currency: BillingCurrency;
  interval: 'monthly';
}

export interface BillingProvider {
  readonly name: BillingProviderName;
  createMonthlyCheckout(input: {
    userId: string;
    email: string;
    plan: PlanId;
    currency: BillingCurrency;
  }): Promise<CheckoutSessionResult>;
  changeMonthlyPlan(input: {
    externalSubscriptionId: string;
    fromPlan: PlanId;
    toPlan: PlanId;
    currency: BillingCurrency;
    remainingRatio: number;
  }): Promise<{ prorationCharge: number; status: 'active' }>;
  cancelAtPeriodEnd(externalSubscriptionId: string): Promise<{ cancelAtPeriodEnd: true }>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
}

export class StripeBillingProvider implements BillingProvider {
  readonly name = 'stripe' as const;

  constructor(private readonly webhookSecret = 'whsec_test_plexi') {}

  async createMonthlyCheckout(input: {
    userId: string;
    email: string;
    plan: PlanId;
    currency: BillingCurrency;
  }): Promise<CheckoutSessionResult> {
    const amount = PLANS[input.plan].monthlyPrice[input.currency];
    const externalId = `sub_stripe_${randomUUID().slice(0, 12)}`;
    return {
      provider: 'stripe',
      externalId,
      checkoutUrl: `https://checkout.stripe.com/test/${externalId}?plan=${input.plan}`,
      amount,
      currency: input.currency,
      interval: 'monthly',
    };
  }

  async changeMonthlyPlan(input: {
    externalSubscriptionId: string;
    fromPlan: PlanId;
    toPlan: PlanId;
    currency: BillingCurrency;
    remainingRatio: number;
  }) {
    return {
      prorationCharge: calculateProrationAmount(
        input.fromPlan,
        input.toPlan,
        input.currency,
        input.remainingRatio,
      ),
      status: 'active' as const,
    };
  }

  async cancelAtPeriodEnd() {
    return { cancelAtPeriodEnd: true as const };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    // Format: t=123456,v1=hex
    const parts = Object.fromEntries(
      signatureHeader.split(',').map((kv) => {
        const [k, v] = kv.trim().split('=');
        return [k, v ?? ''];
      }),
    );
    if (!parts.t || !parts.v1) return false;
    const expected = createHmac('sha256', this.webhookSecret)
      .update(`${parts.t}.${rawBody}`)
      .digest('hex');
    const a = Buffer.from(parts.v1, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

export class PaystackBillingProvider implements BillingProvider {
  readonly name = 'paystack' as const;

  constructor(private readonly webhookSecret = 'psk_test_plexi') {}

  async createMonthlyCheckout(input: {
    userId: string;
    email: string;
    plan: PlanId;
    currency: BillingCurrency;
  }): Promise<CheckoutSessionResult> {
    const amount = PLANS[input.plan].monthlyPrice[input.currency];
    const externalId = `sub_paystack_${randomUUID().slice(0, 12)}`;
    return {
      provider: 'paystack',
      externalId,
      checkoutUrl: `https://checkout.paystack.com/test/${externalId}?plan=${input.plan}`,
      amount,
      currency: input.currency,
      interval: 'monthly',
    };
  }

  async changeMonthlyPlan(input: {
    externalSubscriptionId: string;
    fromPlan: PlanId;
    toPlan: PlanId;
    currency: BillingCurrency;
    remainingRatio: number;
  }) {
    return {
      prorationCharge: calculateProrationAmount(
        input.fromPlan,
        input.toPlan,
        input.currency,
        input.remainingRatio,
      ),
      status: 'active' as const,
    };
  }

  async cancelAtPeriodEnd() {
    return { cancelAtPeriodEnd: true as const };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    const expected = createHmac('sha512', this.webhookSecret)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(signatureHeader.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
