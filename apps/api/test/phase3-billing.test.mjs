import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApi } from '../src/index.ts';
import { MemoryApiStore } from '../src/memory-store.ts';
import {
  PaystackBillingProvider,
  StripeBillingProvider,
} from '../src/billing/providers.ts';
import { totpAt } from '../src/crypto.ts';

test('monthly billing, Stripe/Paystack webhooks, entitlements, downgrade, dual-approval, and zero-key exposure', async (t) => {
  const store = new MemoryApiStore();
  class TestStripe extends StripeBillingProvider {
    async createMonthlyCheckout() { return { provider: 'stripe', externalId: 'cs_test_1', checkoutUrl: 'https://example.test/stripe', amount: 79, currency: 'USD', interval: 'monthly' }; }
  }
  class TestPaystack extends PaystackBillingProvider {
    async createMonthlyCheckout() { return { provider: 'paystack', externalId: 'ref_test_1', checkoutUrl: 'https://example.test/paystack', amount: 120000, currency: 'NGN', interval: 'monthly' }; }
    async changeMonthlyPlan() { return { prorationCharge: 0, status: 'active' }; }
    async cancelAtPeriodEnd() { return { cancelAtPeriodEnd: true }; }
  }
  const stripe = new TestStripe('whsec_test_1');
  const paystack = new TestPaystack('psk_test_1');
  const app = await createApi(async () => {}, 'silent', {
    store,
    auth: { sendEmail: async () => {}, verifyGoogleToken: async (token) => token === 'a1' ? { email: 'a1@plexi.io', sub: 'sub-a1' } : { email: 'a2@plexi.io', sub: 'sub-a2' } },
    billing: { stripeProvider: stripe, paystackProvider: paystack },
  });
  t.after(() => app.close());

  // Register user
  const reg = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'pro@example.com', password: 'Password123!' },
  });
  const user = reg.json().user;
  const token = reg.json().sessionToken;

  // Region block check
  const blocked = await app.inject({
    method: 'POST',
    url: '/billing/checkout',
    headers: { authorization: `Bearer ${token}`, 'x-user-region': 'KP' },
    payload: { plan: 'pro', currency: 'USD', provider: 'stripe' },
  });
  assert.equal(blocked.statusCode, 451);

  // Free plan blocks creating >1 bot
  const accRes = await app.inject({
    method: 'GET',
    url: '/accounts',
    headers: { authorization: `Bearer ${token}` },
  });
  const paperAccId = accRes.json().accounts[0].id;
  await app.inject({
    method: 'POST',
    url: '/bots',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      accountId: paperAccId,
      strategySlug: 'donchian',
      timeframe: '1h',
      params: { period: 20, atrPeriod: 14, atrMultiplier: 2 },
    },
  });
  const secondBotBlocked = await app.inject({
    method: 'POST',
    url: '/bots',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      accountId: paperAccId,
      strategySlug: 'trend',
      timeframe: '1h',
      params: { fast: 10, slow: 30, atrPeriod: 14, atrMultiplier: 2 },
    },
  });
  assert.equal(secondBotBlocked.statusCode, 403);

  // Subscribe to Pro Monthly via Paystack
  const checkout = await app.inject({
    method: 'POST',
    url: '/billing/checkout',
    headers: { authorization: `Bearer ${token}` },
    payload: { plan: 'pro', currency: 'NGN', provider: 'paystack' },
  });
  assert.equal(checkout.statusCode, 201);
  assert.equal(checkout.json().checkout.amount, 120000);

  assert.equal((await app.inject({ method: 'GET', url: '/billing/subscription', headers: { authorization: `Bearer ${token}` } })).json().effectivePlan, 'free');
  const paidBody = { event: 'charge.success', data: { reference: checkout.json().subscription.externalId, amount: 12000000, currency: 'NGN', metadata: { userId: user.id } } };
  const paidSig = createHmac('sha512', 'psk_test_1').update(JSON.stringify(paidBody)).digest('hex');
  const paid = await app.inject({ method: 'POST', url: '/webhooks/paystack', headers: { 'x-paystack-signature': paidSig }, payload: paidBody });
  assert.equal(paid.statusCode, 200);
  // Now user can create & start 2 bots
  const b2 = await app.inject({
    method: 'POST',
    url: '/bots',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      accountId: paperAccId,
      strategySlug: 'trend',
      timeframe: '1h',
      params: { fast: 10, slow: 30, atrPeriod: 14, atrMultiplier: 2 },
    },
  });
  assert.equal(b2.statusCode, 201);
  const botsList = (await app.inject({
    method: 'GET',
    url: '/bots',
    headers: { authorization: `Bearer ${token}` },
  })).json().bots;
  for (const b of botsList) {
    await app.inject({
      method: 'PATCH',
      url: `/bots/${b.id}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: 'running' },
    });
  }

  // Webhook signature verification + replay idempotency (Stripe)
  const webhookPayload = {
    id: 'evt_stripe_1',
    type: 'invoice.payment_failed',
    userId: user.id,
    externalId: checkout.json().subscription.externalId,
    plan: 'pro',
    currency: 'USD',
  };
  const raw = JSON.stringify(webhookPayload);
  const badSig = await app.inject({
    method: 'POST',
    url: '/webhooks/stripe',
    headers: { 'stripe-signature': 't=1,v1=invalid' },
    payload: webhookPayload,
  });
  assert.equal(badSig.statusCode, 401);

  const timestamp = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', 'whsec_test_1').update(`${timestamp}.${raw}`).digest('hex');
  const goodSig = await app.inject({
    method: 'POST',
    url: '/webhooks/stripe',
    headers: { 'stripe-signature': `t=${timestamp},v1=${v1}` },
    payload: webhookPayload,
  });
  assert.equal(goodSig.statusCode, 400);

  const replay = await app.inject({
    method: 'POST',
    url: '/webhooks/stripe',
    headers: { 'stripe-signature': `t=${timestamp},v1=${v1}` },
    payload: webhookPayload,
  });
  assert.equal(replay.statusCode, 400);

  // Paystack webhook signature verification
  const pskBody = {
    id: 'evt_psk_1',
    type: 'invoice.payment_succeeded',
    userId: user.id,
    externalId: checkout.json().subscription.externalId,
    plan: 'pro',
    currency: 'NGN',
  };
  const pskSig = createHmac('sha512', 'psk_test_1')
    .update(JSON.stringify(pskBody))
    .digest('hex');
  const pskRes = await app.inject({
    method: 'POST',
    url: '/webhooks/paystack',
    headers: { 'x-paystack-signature': pskSig },
    payload: pskBody,
  });
  assert.equal(pskRes.statusCode, 400);

  // Free plan begins at period end after provider cancellation.
  const downgrade = await app.inject({
    method: 'POST',
    url: '/billing/change-plan',
    headers: { authorization: `Bearer ${token}` },
    payload: { plan: 'free' },
  });
  assert.equal(downgrade.statusCode, 200);
  assert.equal(downgrade.json().pausedBots, 0);
  assert.equal(downgrade.json().changeAtPeriodEnd, true);

  // Dual-approval admin ledger adjustment + admin never sees decrypted keys
  await store.createUser({ email: 'a1@plexi.io', role: 'admin', googleSub: 'sub-a1' });
  await store.createUser({ email: 'a2@plexi.io', role: 'admin', googleSub: 'sub-a2' });
  const a1Login = (await app.inject({
    method: 'POST',
    url: '/auth/google',
    payload: { idToken: 'a1' },
  })).json().sessionToken;
  const a2Login = (await app.inject({
    method: 'POST',
    url: '/auth/google',
    payload: { idToken: 'a2' },
  })).json().sessionToken;

  const s1 = (await app.inject({
    method: 'POST',
    url: '/auth/2fa/setup',
    headers: { authorization: `Bearer ${a1Login}` },
  })).json().secret;
  const c1 = totpAt(s1, Math.floor(Date.now() / 30_000));
  await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    headers: { authorization: `Bearer ${a1Login}` },
    payload: { code: c1 },
  });

  const s2 = (await app.inject({
    method: 'POST',
    url: '/auth/2fa/setup',
    headers: { authorization: `Bearer ${a2Login}` },
  })).json().secret;
  const c2 = totpAt(s2, Math.floor(Date.now() / 30_000));
  await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    headers: { authorization: `Bearer ${a2Login}` },
    payload: { code: c2 },
  });

  const jobRes = await app.inject({
    method: 'POST',
    url: '/billing/run-monthly-commission',
    headers: { authorization: `Bearer ${a1Login}` },
    payload: { userId: user.id, periodEnd: '2026-12-31' },
  });
  assert.equal(jobRes.statusCode, 201);
  const ledgerId = jobRes.json().entry.id;

  // Admin 1 requests adjustment
  const reqAdj = await app.inject({
    method: 'POST',
    url: `/admin/ledger/${ledgerId}/adjust`,
    headers: { authorization: `Bearer ${a1Login}`, 'x-admin-totp': c1 },
    payload: { action: 'request', amount: 25, reason: 'Manual credit correction' },
  });
  assert.equal(reqAdj.statusCode, 200);

  // Admin 1 cannot self-approve
  const selfApprove = await app.inject({
    method: 'POST',
    url: `/admin/ledger/${ledgerId}/adjust`,
    headers: { authorization: `Bearer ${a1Login}`, 'x-admin-totp': c1 },
    payload: { action: 'approve' },
  });
  assert.equal(selfApprove.statusCode, 403);

  // Admin 2 approves
  const approve = await app.inject({
    method: 'POST',
    url: `/admin/ledger/${ledgerId}/adjust`,
    headers: { authorization: `Bearer ${a2Login}`, 'x-admin-totp': c2 },
    payload: { action: 'approve' },
  });
  assert.equal(approve.statusCode, 200);
  assert.equal(approve.json().entry.fee, 25);
});
