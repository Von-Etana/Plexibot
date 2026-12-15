import { createHmac, timingSafeEqual } from 'node:crypto';
import Stripe from 'stripe';
import {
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

  constructor(private readonly webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? '') {}

  async createMonthlyCheckout(input: {
    userId: string;
    email: string;
    plan: PlanId;
    currency: BillingCurrency;
  }): Promise<CheckoutSessionResult> {
    const amount = PLANS[input.plan].monthlyPrice[input.currency];
    const secret = process.env.STRIPE_SECRET_KEY;
    const price = process.env[`STRIPE_PRICE_${input.plan.toUpperCase()}_${input.currency}`];
    const webUrl = process.env.WEB_URL;
    if (!secret || !price || !webUrl) throw new Error('Stripe checkout is not configured');
    const stripe = new Stripe(secret);
    const configuredPrice = await stripe.prices.retrieve(price);
    if (configuredPrice.unit_amount !== Math.round(amount * 100) ||
        configuredPrice.currency.toUpperCase() !== input.currency ||
        configuredPrice.recurring?.interval !== 'month') throw new Error('Stripe price configuration mismatch');
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription', customer_email: input.email,
      line_items: [{ price, quantity: 1 }],
      client_reference_id: input.userId,
      metadata: { userId: input.userId, plan: input.plan, currency: input.currency },
      subscription_data: { metadata: { userId: input.userId, plan: input.plan, currency: input.currency } },
      success_url: `${webUrl}/billing?checkout=success`, cancel_url: `${webUrl}/billing?checkout=cancel`,
    });
    if (!session.url) throw new Error('Stripe checkout URL unavailable');
    const externalId = session.id;
    return {
      provider: 'stripe',
      externalId,
      checkoutUrl: session.url,
      amount,
      currency: input.currency,
      interval: 'monthly',
    };
  }

  async changeMonthlyPlan(_input: {
    externalSubscriptionId: string;
    fromPlan: PlanId;
    toPlan: PlanId;
    currency: BillingCurrency;
    remainingRatio: number;
  }): Promise<{ prorationCharge: number; status: 'active' }> {
    const secret = process.env.STRIPE_SECRET_KEY;
    const price = process.env[`STRIPE_PRICE_${_input.toPlan.toUpperCase()}_${_input.currency}`];
    if (!secret || !price) throw new Error('Stripe plan change is not configured');
    const stripe = new Stripe(secret);
    const targetPrice = await stripe.prices.retrieve(price);
    if (targetPrice.unit_amount !== Math.round(PLANS[_input.toPlan].monthlyPrice[_input.currency] * 100) ||
        targetPrice.currency.toUpperCase() !== _input.currency || targetPrice.recurring?.interval !== 'month') throw new Error('Stripe price configuration mismatch');
    const sub = await stripe.subscriptions.retrieve(_input.externalSubscriptionId);
    if (!sub.items.data[0]) throw new Error('Subscription has no price');
    const upgrade = PLANS[_input.toPlan].monthlyPrice[_input.currency] > PLANS[_input.fromPlan].monthlyPrice[_input.currency];
    const updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: sub.items.data[0].id, price }],
      proration_behavior: upgrade ? 'always_invoice' : 'none',
      payment_behavior: 'error_if_incomplete',
      expand: ['latest_invoice'],
    });
    const invoice = typeof updated.latest_invoice === 'object' ? updated.latest_invoice : null;
    if (upgrade && (!invoice || invoice.status !== 'paid')) throw new Error('Plan change payment is unconfirmed');
    return { prorationCharge: upgrade ? (invoice?.amount_paid ?? 0) / 100 : 0, status: 'active' as const };
  }

  async cancelAtPeriodEnd(externalSubscriptionId: string) {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('Stripe cancellation is not configured');
    await new Stripe(process.env.STRIPE_SECRET_KEY).subscriptions.update(externalSubscriptionId, { cancel_at_period_end: true });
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
    if (!this.webhookSecret || !parts.t || !parts.v1 || !/^\d+$/.test(parts.t) || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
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

  constructor(private readonly webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET ?? '') {}

  async createMonthlyCheckout(input: {
    userId: string;
    email: string;
    plan: PlanId;
    currency: BillingCurrency;
  }): Promise<CheckoutSessionResult> {
    const amount = PLANS[input.plan].monthlyPrice[input.currency];
    const key = process.env.PAYSTACK_SECRET_KEY;
    const planCode = process.env[`PAYSTACK_PLAN_${input.plan.toUpperCase()}_${input.currency}`];
    if (!key || !planCode) throw new Error('Paystack checkout is not configured');
    const planResponse = await fetch(`https://api.paystack.co/plan/${encodeURIComponent(planCode)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!planResponse.ok) throw new Error('Paystack plan lookup failed');
    const configuredPlan = await planResponse.json() as { data?: { amount?: number; currency?: string; interval?: string } };
    if (configuredPlan.data?.amount !== Math.round(amount * 100) ||
        configuredPlan.data.currency !== input.currency || configuredPlan.data.interval !== 'monthly') throw new Error('Paystack plan configuration mismatch');
    const response = await fetch('https://api.paystack.co/transaction/initialize', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: input.email, amount: Math.round(amount * 100), plan: planCode, metadata: { userId: input.userId, plan: input.plan, currency: input.currency } }) });
    if (!response.ok) throw new Error('Paystack checkout failed');
    const result = await response.json() as { data?: { reference?: string; authorization_url?: string } };
    if (!result.data?.reference || !result.data.authorization_url) throw new Error('Paystack checkout response invalid');
    const externalId = result.data.reference;
    return {
      provider: 'paystack',
      externalId,
      checkoutUrl: result.data.authorization_url,
      amount,
      currency: input.currency,
      interval: 'monthly',
    };
  }

  async changeMonthlyPlan(_input: {
    externalSubscriptionId: string;
    fromPlan: PlanId;
    toPlan: PlanId;
    currency: BillingCurrency;
    remainingRatio: number;
  }): Promise<{ prorationCharge: number; status: 'active' }> {
    void _input;
    throw new Error('Paystack plan changes require a new checkout');
  }

  async cancelAtPeriodEnd(externalSubscriptionId: string) {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key || !externalSubscriptionId.startsWith('SUB_')) throw new Error('Paystack subscription is unavailable for cancellation');
    const detail = await fetch(`https://api.paystack.co/subscription/${encodeURIComponent(externalSubscriptionId)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!detail.ok) throw new Error('Paystack subscription lookup failed');
    const body = await detail.json() as { data?: { email_token?: string } };
    if (!body.data?.email_token) throw new Error('Paystack cancellation token unavailable');
    const disabled = await fetch('https://api.paystack.co/subscription/disable', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: externalSubscriptionId, token: body.data.email_token }) });
    if (!disabled.ok) throw new Error('Paystack cancellation failed');
    return { cancelAtPeriodEnd: true as const };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    if (!this.webhookSecret || !signatureHeader) return false;
    if (signatureHeader.startsWith('t=')) {
      const fields = signatureHeader.split(',').map((s) => s.trim());
      const timestamp = fields.find((s) => s.startsWith('t='))?.slice(2);
      if (!timestamp || !/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
      const expectedNew = createHmac('sha512', this.webhookSecret).update(`${timestamp}.${rawBody}`).digest('hex');
      return fields.filter((s) => s.startsWith('v1=')).some((s) => {
        const signature = s.slice(3).split(':').at(-1) ?? '';
        const a = Buffer.from(signature, 'utf8'); const b = Buffer.from(expectedNew, 'utf8');
        return a.length === b.length && timingSafeEqual(a, b);
      });
    }
    const legacySecret = process.env.PAYSTACK_SECRET_KEY ?? this.webhookSecret;
    const expected = createHmac('sha512', legacySecret)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(signatureHeader.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
