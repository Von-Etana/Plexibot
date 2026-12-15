import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createAuthGuards } from '../auth-middleware.js';
import type { ApiStore } from '../store.js';
import { verifyTotp } from '../crypto.js';
import { PLANS, type BillingCurrency, type PlanId } from '../billing/plans.js';
import {
  PaystackBillingProvider,
  StripeBillingProvider,
  type BillingProvider,
} from '../billing/providers.js';
import { EntitlementService } from '../billing/entitlements.js';
import { calculateHwmCommission } from '../billing/hwm-ledger.js';

const checkoutSchema = z.object({
  plan: z.enum(['starter', 'pro', 'elite']),
  currency: z.enum(['USD', 'EUR', 'NGN']).default('USD'),
  provider: z.enum(['stripe', 'paystack']).default('stripe'),
});

const changePlanSchema = z.object({
  plan: z.enum(['free', 'starter', 'pro', 'elite']),
});

const flowSchema = z.object({
  accountId: z.string().uuid(),
  kind: z.enum(['deposit', 'withdrawal']),
  amount: z.number().positive(),
  currency: z.string().default('USD'),
});

const BLOCKED_REGIONS = new Set(['KP', 'IR', 'SY', 'CU']);

export interface BillingRouteOptions {
  stripeProvider?: StripeBillingProvider;
  paystackProvider?: PaystackBillingProvider;
}

export function registerBillingRoutes(
  app: FastifyInstance,
  store: ApiStore,
  guards: ReturnType<typeof createAuthGuards>,
  options: BillingRouteOptions = {},
) {
  const providers: Record<'stripe' | 'paystack', BillingProvider> = {
    stripe: options.stripeProvider ?? new StripeBillingProvider(),
    paystack: options.paystackProvider ?? new PaystackBillingProvider(),
  };
  const entitlements = new EntitlementService(store);

  app.get('/billing/plans', async () => ({
    plans: Object.values(PLANS),
  }));

  app.get(
    '/billing/subscription',
    { preHandler: guards.requireAuth },
    async (req) => {
      const [subscription, pendingSubscription, effectivePlan, invoices] = await Promise.all([
        store.getActiveSubscription(req.auth!.user.id),
        store.getPendingSubscription(req.auth!.user.id),
        entitlements.getEffectivePlan(req.auth!.user.id),
        store.listInvoices(req.auth!.user.id),
      ]);
      return {
        subscription,
        pendingSubscription,
        effectivePlan,
        entitlements: PLANS[effectivePlan].entitlements,
        invoices,
      };
    },
  );

  app.post(
    '/billing/checkout',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const region = String(req.headers['x-user-region'] ?? '').toUpperCase();
      if (BLOCKED_REGIONS.has(region)) {
        return res.code(451).send({ error: 'Service unavailable in this jurisdiction' });
      }
      const parsed = checkoutSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid checkout payload' });
      }
      if (await entitlements.getEffectivePlan(req.auth!.user.id) !== 'free') {
        return res.code(409).send({ error: 'Use plan change for an existing subscription' });
      }
      const pending = await store.getPendingSubscription(req.auth!.user.id);
      if (pending && Date.now() - pending.createdAt.getTime() < 24 * 3600_000) {
        return res.code(409).send({ error: 'A checkout is already pending' });
      }
      const provider = providers[parsed.data.provider];
      const session = await provider.createMonthlyCheckout({
        userId: req.auth!.user.id,
        email: req.auth!.user.email,
        plan: parsed.data.plan,
        currency: parsed.data.currency,
      });
      const sub = await store.upsertSubscription({
        userId: req.auth!.user.id,
        plan: parsed.data.plan,
        provider: provider.name,
        externalId: session.externalId,
        status: 'pending',
        currency: session.currency,
      });
      return res.code(201).send({ checkout: session, subscription: sub });
    },
  );

  app.post(
    '/billing/change-plan',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = changePlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid plan change payload' });
      }
      const userId = req.auth!.user.id;
      const currentSub = await store.getActiveSubscription(userId);
      const fromPlan = (currentSub?.plan ?? 'free') as PlanId;
      const toPlan = parsed.data.plan;
      const currency = (currentSub?.currency ?? 'USD') as BillingCurrency;
      const providerName =
        currentSub?.provider === 'paystack' ? 'paystack' : 'stripe';

      if (!currentSub || currentSub.status !== 'active') return res.code(409).send({ error: 'No active paid subscription' });
      if (toPlan === 'free') {
        await providers[providerName].cancelAtPeriodEnd(currentSub.externalId);
        const subscription = await store.upsertSubscription({ userId, plan: currentSub.plan,
          provider: providerName, externalId: currentSub.externalId, status: 'active', currency,
          cancelAtPeriodEnd: true });
        return res.send({ subscription, effectivePlan: fromPlan, changeAtPeriodEnd: true, pausedBots: 0 });
      }
      if (providerName === 'paystack') {
        const pending = await store.getPendingSubscription(userId);
        if (pending && Date.now() - pending.createdAt.getTime() < 24 * 3600_000) {
          return res.code(409).send({ error: 'A checkout is already pending' });
        }
        const checkout = await providers.paystack.createMonthlyCheckout({ userId,
          email: req.auth!.user.email, plan: toPlan, currency });
        await providers.paystack.cancelAtPeriodEnd(currentSub.externalId);
        await store.upsertSubscription({ userId, plan: currentSub.plan, provider: 'paystack',
          externalId: currentSub.externalId, status: 'active', currency, cancelAtPeriodEnd: true });
        const subscription = await store.upsertSubscription({ userId, plan: toPlan,
          provider: 'paystack', externalId: checkout.externalId, status: 'pending', currency });
        return res.send({ checkout, subscription, effectivePlan: fromPlan, pausedBots: 0 });
      }
      const change = await providers[providerName].changeMonthlyPlan({
        externalSubscriptionId: currentSub?.externalId ?? 'sub_free',
        fromPlan,
        toPlan,
        currency,
        remainingRatio: Math.max(0, Math.min(1, (currentSub.currentPeriodEnd.getTime() - Date.now()) / (currentSub.currentPeriodEnd.getTime() - currentSub.currentPeriodStart.getTime()))),
      });

      const updatedSub = await store.upsertSubscription({
        userId,
        plan: toPlan,
        provider: providerName,
        externalId: currentSub?.externalId ?? `sub_${userId.slice(0, 8)}`,
        status: 'active',
        currency,
      });

      if (change.prorationCharge > 0) {
        await store.createInvoice({
          subscriptionId: updatedSub.id,
          amount: change.prorationCharge,
          currency,
          externalId: `inv_pro_${Date.now()}`,
        });
      }

      const pausedBots = await entitlements.enforceDowngrade(userId, toPlan);
      return res.send({
        subscription: updatedSub,
        prorationCharge: change.prorationCharge,
        pausedBots,
      });
    },
  );

  app.post(
    '/billing/cancel',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const sub = await store.getActiveSubscription(req.auth!.user.id);
      if (!sub) return res.code(404).send({ error: 'No active subscription' });
      await providers[sub.provider === 'paystack' ? 'paystack' : 'stripe'].cancelAtPeriodEnd(sub.externalId);
      const updated = await store.upsertSubscription({
        userId: req.auth!.user.id,
        plan: sub.plan,
        provider: sub.provider,
        externalId: sub.externalId,
        status: sub.status,
        currency: sub.currency,
        cancelAtPeriodEnd: true,
      });
      return res.send({ subscription: updated });
    },
  );

  app.post(
    '/billing/equity-flow',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = flowSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid equity flow' });
      }
      await store.recordEquityFlow({
        userId: req.auth!.user.id,
        ...parsed.data,
      });
      return res.code(201).send({ ok: true });
    },
  );

  app.get(
    '/billing/commission-breakdown',
    { preHandler: guards.requireAuth },
    async (req) => {
      const ledger = await store.listCommissionLedger(req.auth!.user.id);
      return { ledger };
    },
  );

  app.post(
    '/billing/run-monthly-commission',
    { preHandler: guards.requireAdmin },
    async (req, res) => {
      const parsed = z
        .object({ userId: z.string().uuid(), periodEnd: z.string().min(8) })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid commission job payload' });
      }
      const { userId, periodEnd } = parsed.data;
      const [planId, snapshots, netFlows, existing] = await Promise.all([
        entitlements.getEffectivePlan(userId),
        store.listEquitySnapshots(userId),
        store.getCumulativeNetFlows(userId),
        store.listCommissionLedger(userId),
      ]);
      const endingEquity = snapshots.at(-1)?.equity ?? 10000;
      const prevEntry = existing.at(-1);
      const previousHwm = prevEntry
        ? Math.max(
            prevEntry.previousHigh,
            prevEntry.endingEquity -
              Number(prevEntry.calculationInputs.cumulativeNetFlows ?? 0),
          )
        : 10000;
      const calc = calculateHwmCommission({
        userId,
        periodEnd,
        previousHwm,
        endingEquity,
        cumulativeNetFlows: netFlows,
        commissionRate: PLANS[planId].commissionRate,
        prevHash: prevEntry?.entryHash ?? 'GENESIS',
      });
      const entry = await store.appendCommissionEntry({
        userId,
        previousHigh: calc.previousHwm,
        endingEquity: calc.endingEquity,
        fee: calc.fee,
        periodEnd,
        prevHash: calc.prevHash,
        entryHash: calc.entryHash,
        calculationInputs: {
          cumulativeNetFlows: calc.cumulativeNetFlows,
          adjustedEquity: calc.adjustedEquity,
          profitAboveHwm: calc.profitAboveHwm,
          newHwm: calc.newHwm,
          commissionRate: calc.commissionRate,
        },
      });
      return res.code(201).send({ entry });
    },
  );

  // Idempotent, signature-verified webhooks
  async function handleWebhook(
    providerName: 'stripe' | 'paystack',
    rawBody: string,
    sigHeader: string,
    body: Record<string, unknown>,
  ) {
    const provider = providers[providerName];
    if (!provider.verifyWebhookSignature(rawBody, sigHeader)) {
      return { status: 401, body: { error: 'Invalid webhook signature' } };
    }
    const stripeObject = (body.data as { object?: Record<string, unknown> } | undefined)?.object;
    const paystackData = body.data as Record<string, unknown> | undefined;
    const obj = providerName === 'stripe' ? stripeObject : paystackData;
    const meta = (obj?.metadata ?? {}) as Record<string, unknown>;
    const eventId = String(body.id ?? (providerName === 'paystack' ? paystackData?.reference ?? '' : ''));
    const eventType = String(providerName === 'paystack' ? body.event ?? '' : body.type ?? '');
    const status = providerName === 'stripe'
      ? eventType === 'invoice.paid' && Number(obj?.amount_paid ?? 0) > 0 ? 'active'
        : eventType === 'invoice.payment_failed' ? 'past_due'
        : eventType === 'customer.subscription.deleted' ? 'canceled' : 'noop'
      : eventType === 'charge.success' ? 'active'
        : eventType === 'invoice.payment_failed' ? 'past_due'
        : eventType === 'subscription.disable' ? 'canceled' : 'noop';
    const checkoutId = providerName === 'stripe' && eventType === 'checkout.session.completed'
      ? String(obj?.id ?? '') : providerName === 'paystack' ? String(obj?.reference ?? '') : '';
    const stripeParent = obj?.parent as { subscription_details?: { subscription?: string } } | undefined;
    const subscriptionId = providerName === 'stripe'
      ? String(obj?.subscription ?? stripeParent?.subscription_details?.subscription ?? (eventType === 'customer.subscription.deleted' ? obj?.id : '') ?? '')
      : String((obj?.subscription as { subscription_code?: string } | undefined)?.subscription_code ?? obj?.subscription_code ?? '');
    const userId = String(meta.userId ?? '');
    const stripeLines = (obj?.lines as { data?: Array<{ period?: { end?: number } }> } | undefined)?.data;
    const paystackSubscription = obj?.subscription as { next_payment_date?: string } | undefined;
    const periodEndRaw = providerName === 'stripe' ? stripeLines?.[0]?.period?.end
      : paystackSubscription?.next_payment_date ?? obj?.next_payment_date;
    const periodEnd = periodEndRaw ? new Date(providerName === 'stripe' ? Number(periodEndRaw) * 1000 : String(periodEndRaw)) : undefined;
    if (!eventId || !eventType || !obj || (!checkoutId && !subscriptionId)) {
      return { status: 400, body: { error: 'Malformed webhook event' } };
    }
    const result = await store.applyBillingEvent({ provider: providerName, eventId, eventType,
      payload: body, checkoutId, subscriptionId, userId, status,
      paidAmountMinor: providerName === 'paystack' && status === 'active' ? Number(obj?.amount) : undefined,
      paidCurrency: providerName === 'paystack' && status === 'active' ? String(obj?.currency ?? '') : undefined,
      periodEnd: periodEnd && !Number.isNaN(periodEnd.getTime()) ? periodEnd : undefined });
    if (result === 'duplicate') {
      return { status: 200, body: { ok: true, duplicate: true } };
    }
    if (result === 'unmatched') return { status: 409, body: { error: 'Unmatched billing event' } };
    return { status: 200, body: { ok: true } };
  }

  app.post('/webhooks/stripe', async (req, res) => {
    const raw = (req as typeof req & { rawJsonBody?: string }).rawJsonBody ?? '';
    const sig = String(req.headers['stripe-signature'] ?? '');
    const out = await handleWebhook(
      'stripe',
      raw,
      sig,
      (req.body as Record<string, unknown>) ?? {},
    );
    return res.code(out.status).send(out.body);
  });
  const feePolicySchema = z.object({ product: z.enum(['solana_manual','solana_automated','forex_performance','other']), rateBps: z.number().int().min(0).max(10000), effectiveAt: z.string().datetime(), reason: z.string().min(3).max(200) });

  app.post('/webhooks/paystack', async (req, res) => {
    const raw = (req as typeof req & { rawJsonBody?: string }).rawJsonBody ?? '';
    const sig = String(req.headers['paystack-signature'] ?? req.headers['x-paystack-signature'] ?? '');
    const out = await handleWebhook(
      'paystack',
      raw,
      sig,
      (req.body as Record<string, unknown>) ?? {},
    );
    return res.code(out.status).send(out.body);
  });

  // Admin Ledger (Dual Approval), Reconciliation, Rebates
  app.get('/admin/fee-policies', { preHandler: guards.requireAdmin }, async () => ({ policies: await store.listFeePolicies() }));
  app.post('/admin/fee-policies', { preHandler: guards.requireAdmin }, async (req, res) => {
    const admin = req.auth!.user; const totp = req.headers['x-admin-totp'];
    if (!admin.totpEnabled || !admin.totpSecret || typeof totp !== 'string' || !verifyTotp(admin.totpSecret, totp)) return res.code(403).send({ error: 'Admin 2FA verification required' });
    const parsed = feePolicySchema.safeParse(req.body); if (!parsed.success) return res.code(400).send({ error: 'Invalid fee policy' });
    const policy = await store.createFeePolicy({ ...parsed.data, effectiveAt: new Date(parsed.data.effectiveAt), createdBy: admin.id });
    await store.recordAuditLog({ userId: admin.id, action: 'FEE_POLICY_CREATED', details: { policyId: policy.id, product: policy.product, rateBps: policy.rateBps, reason: policy.reason } });
    return res.code(201).send({ policy });
  });
  app.post('/admin/fee-policies/:id/approve', { preHandler: guards.requireAdmin }, async (req, res) => {
    const admin = req.auth!.user; const totp = req.headers['x-admin-totp']; if (!admin.totpEnabled || !admin.totpSecret || typeof totp !== 'string' || !verifyTotp(admin.totpSecret, totp)) return res.code(403).send({ error: 'Admin 2FA verification required' });
    try { const policy = await store.approveFeePolicy(String((req.params as {id:string}).id), admin.id); if (!policy) return res.code(404).send({ error: 'Pending fee policy not found' }); await store.recordAuditLog({ userId: admin.id, action: 'FEE_POLICY_APPROVED', details: { policyId: policy.id, product: policy.product, rateBps: policy.rateBps } }); return { policy }; } catch (e) { return res.code(403).send({ error: e instanceof Error ? e.message : 'Approval failed' }); }
  });
  app.post('/admin/fee-policies/:id/retire', { preHandler: guards.requireAdmin }, async (req, res) => {
    const admin = req.auth!.user; const totp = req.headers['x-admin-totp']; if (!admin.totpEnabled || !admin.totpSecret || typeof totp !== 'string' || !verifyTotp(admin.totpSecret, totp)) return res.code(403).send({ error: 'Admin 2FA verification required' });
    const policy = await store.retireFeePolicy(String((req.params as {id:string}).id), admin.id); if (!policy) return res.code(404).send({ error: 'Fee policy not found' }); await store.recordAuditLog({ userId: admin.id, action: 'FEE_POLICY_RETIRED', details: { policyId: policy.id } }); return { policy };
  });
  app.get(
    '/admin/ledger',
    { preHandler: guards.requireAdmin },
    async () => ({
      ledger: await store.listCommissionLedger(),
    }),
  );

  app.post(
    '/admin/ledger/:id/adjust',
    { preHandler: guards.requireAdmin },
    async (req, res) => {
      const admin = req.auth!.user;
      const totp = req.headers['x-admin-totp'];
      if (
        !admin.totpEnabled ||
        !admin.totpSecret ||
        typeof totp !== 'string' ||
        !verifyTotp(admin.totpSecret, totp)
      ) {
        return res.code(403).send({ error: 'Admin 2FA verification required' });
      }
      const { id } = req.params as { id: string };
      const parsed = z
        .object({
          action: z.enum(['request', 'approve']),
          amount: z.number().optional(),
          reason: z.string().min(3).max(200).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid adjustment payload' });
      }
      if (parsed.data.action === 'request') {
        if (typeof parsed.data.amount !== 'number' || !parsed.data.reason) {
          return res.code(400).send({ error: 'Amount and reason required' });
        }
        const entry = await store.requestLedgerAdjustment({
          ledgerId: id,
          amount: parsed.data.amount,
          reason: parsed.data.reason,
          adjustedBy: admin.id,
        });
        if (!entry) return res.code(404).send({ error: 'Ledger entry not found' });
        await store.recordAuditLog({
          userId: admin.id,
          action: 'LEDGER_ADJUSTMENT_REQUESTED',
          details: { ledgerId: id, amount: parsed.data.amount, reason: parsed.data.reason },
        });
        return res.send({ entry });
      }
      try {
        const entry = await store.approveLedgerAdjustment({
          ledgerId: id,
          approvedBy: admin.id,
        });
        if (!entry) return res.code(404).send({ error: 'Pending adjustment not found' });
        await store.recordAuditLog({
          userId: admin.id,
          action: 'LEDGER_ADJUSTMENT_APPROVED',
          details: { ledgerId: id },
        });
        return res.send({ entry });
      } catch (err) {
        return res.code(403).send({
          error: err instanceof Error ? err.message : 'Dual approval required',
        });
      }
    },
  );

  app.get(
    '/admin/reconciliation',
    { preHandler: guards.requireAdmin },
    async () => ({
      events: await store.listReconciliationEvents(),
    }),
  );

  app.get(
    '/admin/rebates',
    { preHandler: guards.requireAdmin },
    async () => ({
      rebates: await store.listRebateAttributions(),
    }),
  );

  // Legal & Compliance
  app.get('/legal/documents', async () => ({
    version: '2026-01',
    legalReviewStatus: 'PLACEHOLDER_REQUIRES_LEGAL_REVIEW',
    blockedRegions: Array.from(BLOCKED_REGIONS),
  }));

  app.post(
    '/account/export',
    { preHandler: guards.requireAuth },
    async (req) => {
      const userId = req.auth!.user.id;
      await store.recordDataRequest(userId, 'export');
      const [accounts, bots, ledger, notes] = await Promise.all([
        store.listExchangeAccounts(userId),
        store.listBots(userId),
        store.listCommissionLedger(userId),
        store.listJournalNotes(userId),
      ]);
      return {
        exportedAt: new Date().toISOString(),
        user: { id: userId, email: req.auth!.user.email },
        accounts,
        bots,
        commissionLedger: ledger,
        journalNotes: notes,
      };
    },
  );

  app.post(
    '/account/delete',
    { preHandler: guards.requireAuth },
    async (req) => {
      const userId = req.auth!.user.id;
      await store.recordDataRequest(userId, 'delete');
      await store.closeAllBotsAndPositions(userId);
      await store.revokeAllUserSessions(userId);
      return { ok: true, status: 'deletion_queued' };
    },
  );
}
