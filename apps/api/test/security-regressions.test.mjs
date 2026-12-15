import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApi } from '../src/index.ts';
import { MemoryApiStore } from '../src/memory-store.ts';
import { PaystackBillingProvider } from '../src/billing/providers.ts';

test('unverified Google claims cannot enter or link another account; reset tokens stay out of responses', async (t) => {
  const store = new MemoryApiStore();
  const emails = [];
  const app = await createApi(async () => {}, 'silent', { store, auth: {
    sendEmail: async (_to, _subject, url) => { emails.push(url); },
    verifyGoogleToken: async (idToken) => {
      if (idToken !== 'valid') throw new Error('bad token');
      return { email: 'owner@example.com', sub: 'google-owner' };
    },
  } });
  t.after(() => app.close());
  const registered = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'owner@example.com', password: 'Password123!' } });
  assert.equal(registered.statusCode, 201);
  assert.equal(registered.json().verificationToken, undefined);
  const forged = await app.inject({ method: 'POST', url: '/auth/google', payload: { email: 'owner@example.com', googleSub: 'google-owner' } });
  assert.equal(forged.statusCode, 400);
  const existingEmail = await app.inject({ method: 'POST', url: '/auth/google', payload: { idToken: 'valid' } });
  assert.equal(existingEmail.statusCode, 409);
  const linked = await app.inject({ method: 'POST', url: '/auth/google/link', headers: { authorization: `Bearer ${registered.json().sessionToken}` }, payload: { idToken: 'valid' } });
  assert.equal(linked.statusCode, 200);
  const forgot = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'owner@example.com' } });
  assert.deepEqual(forgot.json(), { ok: true });
  assert.ok(new URL(emails.at(-1)).searchParams.get('reset'));
});

test('paid access requires signed payment and webhook retries remain possible', async (t) => {
  class TestPaystack extends PaystackBillingProvider {
    async createMonthlyCheckout() { return { provider: 'paystack', externalId: 'pay-ref-1', checkoutUrl: 'https://example.test/pay', amount: 120000, currency: 'NGN', interval: 'monthly' }; }
  }
  const store = new MemoryApiStore();
  const apply = store.applyBillingEvent.bind(store);
  let fail = true;
  store.applyBillingEvent = async (event) => { if (fail) { fail = false; throw new Error('transient'); } return apply(event); };
  const app = await createApi(async () => {}, 'silent', { store,
    auth: { sendEmail: async () => {} }, billing: { paystackProvider: new TestPaystack('test-secret') } });
  t.after(() => app.close());
  const reg = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'payer@example.com', password: 'Password123!' } });
  const token = reg.json().sessionToken;
  const checkout = await app.inject({ method: 'POST', url: '/billing/checkout', headers: { authorization: `Bearer ${token}` }, payload: { plan: 'pro', currency: 'NGN', provider: 'paystack' } });
  assert.equal(checkout.statusCode, 201);
  const before = await app.inject({ method: 'GET', url: '/billing/subscription', headers: { authorization: `Bearer ${token}` } });
  assert.equal(before.json().effectivePlan, 'free');
  const raw = `{ "event": "charge.success", "data": { "reference": "pay-ref-1", "amount": 12000000, "currency": "NGN", "metadata": { "userId": "${reg.json().user.id}" } } }`;
  const sig = createHmac('sha512', 'test-secret').update(raw).digest('hex');
  const headers = { 'content-type': 'application/json', 'x-paystack-signature': sig };
  const failed = await app.inject({ method: 'POST', url: '/webhooks/paystack', headers, payload: raw });
  assert.equal(failed.statusCode, 500);
  const paid = await app.inject({ method: 'POST', url: '/webhooks/paystack', headers, payload: raw });
  assert.equal(paid.statusCode, 200);
  const replay = await app.inject({ method: 'POST', url: '/webhooks/paystack', headers, payload: raw });
  assert.equal(replay.json().duplicate, true);
  const after = await app.inject({ method: 'GET', url: '/billing/subscription', headers: { authorization: `Bearer ${token}` } });
  assert.equal(after.json().effectivePlan, 'pro');
  const altered = await app.inject({ method: 'POST', url: '/webhooks/paystack', headers, payload: raw.replace('charge.success', 'invoice.payment_failed') });
  assert.equal(altered.statusCode, 401);
});
