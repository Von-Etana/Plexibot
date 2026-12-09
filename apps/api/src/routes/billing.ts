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
  remainingRatio: z.number().min(0).max(1).default(0.5),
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
      const [subscription, effectivePlan, invoices] = await Promise.all([
        store.getActiveSubscription(req.auth!.user.id),
        entitlements.getEffectivePlan(req.auth!.user.id),
        store.listInvoices(req.auth!.user.id),
      ]);
      return {
        subscription,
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
        status: 'active',
        currency: session.currency,
      });
      await store.createInvoice({
        subscriptionId: sub.id,
        amount: session.amount,
        currency: session.currency,
        externalId: `inv_${session.externalId}`,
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

      const change = await providers[providerName].changeMonthlyPlan({
        externalSubscriptionId: currentSub?.externalId ?? 'sub_free',
        fromPlan,
        toPlan,
        currency,
        remainingRatio: parsed.data.remainingRatio,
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
    const eventId = String(body.id ?? '');
    const eventType = String(body.type ?? '');
    const userId = String(body.userId ?? '');
    const externalId = String(body.externalId ?? '');
    const plan = String(body.plan ?? 'starter');
    const currency = String(body.currency ?? 'USD');
    if (!eventId || !eventType || !userId || !externalId) {
      return { status: 400, body: { error: 'Malformed webhook event' } };
    }
    const firstTime = await store.recordWebhookEvent(
      providerName,
      eventId,
      eventType,
      body,
    );
    if (!firstTime) {
      return { status: 200, body: { ok: true, duplicate: true } };
    }
    if (eventType === 'invoice.payment_failed') {
      const graceUntil = new Date(Date.now() + 3 * 86400_000);
      await store.upsertSubscription({
        userId,
        plan,
        provider: providerName,
        externalId,
        status: 'past_due',
        currency,
        graceUntil,
        retryCount: 1,
      });
    } else if (
      eventType === 'invoice.payment_succeeded' ||
      eventType === 'subscription.updated'
    ) {
      await store.upsertSubscription({
        userId,
        plan,
        provider: providerName,
        externalId,
        status: 'active',
        currency,
        graceUntil: null,
        retryCount: 0,
      });
    } else if (eventType === 'customer.subscription.deleted') {
      await store.upsertSubscription({
        userId,
        plan: 'free',
        provider: providerName,
        externalId,
        status: 'canceled',
        currency,
      });
      await entitlements.enforceDowngrade(userId, 'free');
    }
    return { status: 200, body: { ok: true } };
  }

  app.post('/webhooks/stripe', async (req, res) => {
    const raw = JSON.stringify(req.body ?? {});
    const sig = String(req.headers['stripe-signature'] ?? '');
    const out = await handleWebhook(
      'stripe',
      raw,
      sig,
      (req.body as Record<string, unknown>) ?? {},
    );
    return res.code(out.status).send(out.body);
  });

  app.post('/webhooks/paystack', async (req, res) => {
    const raw = JSON.stringify(req.body ?? {});
    const sig = String(req.headers['x-paystack-signature'] ?? '');
    const out = await handleWebhook(
      'paystack',
      raw,
      sig,
      (req.body as Record<string, unknown>) ?? {},
    );
    return res.code(out.status).send(out.body);
  });

  // Admin Ledger (Dual Approval), Reconciliation, Rebates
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
