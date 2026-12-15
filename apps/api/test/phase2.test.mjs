import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EnvKeyProvider } from '@plexi/core';
import { createApi } from '../src/index.ts';
import { MemoryApiStore } from '../src/memory-store.ts';
import { totpAt } from '../src/crypto.ts';

function makeKeyProvider() {
  return new EnvKeyProvider('k1', { k1: randomBytes(32).toString('base64') });
}

test('auth, 2FA enforcement, session rotation, revocation, and RBAC', async (t) => {
  const store = new MemoryApiStore();
  const emails = [];
  const app = await createApi(async () => {}, 'silent', {
    store,
    auth: { sendEmail: async (_to, _subject, url) => { emails.push(url); }, verifyGoogleToken: async () => ({ email: 'admin@example.com', sub: 'google-admin-1' }) },
    trading: { keyProvider: makeKeyProvider() },
  });
  t.after(() => app.close());

  // 1. Register user A
  const regA = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'alice@example.com', password: 'Password123!' },
  });
  assert.equal(regA.statusCode, 201);
  const bodyA = regA.json();
  assert.ok(bodyA.sessionToken);
  assert.equal(bodyA.verificationToken, undefined);

  // Verify email
  const ver = await app.inject({
    method: 'POST',
    url: '/auth/verify-email',
    payload: { token: new URL(emails[0]).searchParams.get('verify') },
  });
  assert.equal(ver.statusCode, 200);

  // 2. Setup & verify 2FA
  const setup = await app.inject({
    method: 'POST',
    url: '/auth/2fa/setup',
    headers: { authorization: `Bearer ${bodyA.sessionToken}` },
  });
  assert.equal(setup.statusCode, 200);
  const { secret } = setup.json();
  const code = totpAt(secret, Math.floor(Date.now() / 30_000));
  const verify2fa = await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    headers: { authorization: `Bearer ${bodyA.sessionToken}` },
    payload: { code },
  });
  assert.equal(verify2fa.statusCode, 200);
  const { recoveryCodes } = verify2fa.json();
  assert.equal(recoveryCodes.length, 8);

  // 3. Login fails without 2FA, succeeds with 2FA or recovery code
  const loginNo2fa = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: 'alice@example.com', password: 'Password123!' },
  });
  assert.equal(loginNo2fa.statusCode, 401);

  const loginOk = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: {
      email: 'alice@example.com',
      password: 'Password123!',
      recoveryCode: recoveryCodes[0],
    },
  });
  assert.equal(loginOk.statusCode, 200);
  const rotatedToken = loginOk.json().sessionToken;

  // 4. Session rotation revokes old token
  const rot = await app.inject({
    method: 'POST',
    url: '/auth/rotate',
    headers: { authorization: `Bearer ${rotatedToken}` },
  });
  assert.equal(rot.statusCode, 200);
  const newToken = rot.json().sessionToken;
  const oldCheck = await app.inject({
    method: 'GET',
    url: '/auth/me',
    headers: { authorization: `Bearer ${rotatedToken}` },
  });
  assert.equal(oldCheck.statusCode, 401);

  // 5. Logout revokes session
  const logout = await app.inject({
    method: 'POST',
    url: '/auth/logout',
    headers: { authorization: `Bearer ${newToken}` },
  });
  assert.equal(logout.statusCode, 200);
  const afterLogout = await app.inject({
    method: 'GET',
    url: '/auth/me',
    headers: { authorization: `Bearer ${newToken}` },
  });
  assert.equal(afterLogout.statusCode, 401);

  // 6. RBAC: user cannot access /admin/users, admin can
  const adminCheckFail = await app.inject({
    method: 'GET',
    url: '/admin/users',
    headers: { authorization: `Bearer ${bodyA.sessionToken}` },
  });
  assert.equal(adminCheckFail.statusCode, 403);

  await store.createUser({
    email: 'admin@example.com',
    role: 'admin',
    googleSub: 'google-admin-1',
  });
  const adminLogin = await app.inject({
    method: 'POST',
    url: '/auth/google',
    payload: { idToken: 'verified-admin' },
  });
  assert.equal(adminLogin.statusCode, 200);
  const adminOk = await app.inject({
    method: 'GET',
    url: '/admin/users',
    headers: { authorization: `Bearer ${adminLogin.json().sessionToken}` },
  });
  assert.equal(adminOk.statusCode, 200);
  assert.ok(adminOk.json().users.length >= 2);

  // Admin mutating actions require 2FA enabled + valid x-admin-totp
  const adminToken = adminLogin.json().sessionToken;
  const adminKillNo2fa = await app.inject({
    method: 'POST',
    url: '/admin/kill-switch',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { enabled: true, reason: 'Emergency' },
  });
  assert.equal(adminKillNo2fa.statusCode, 403);

  const adminSetup = await app.inject({
    method: 'POST',
    url: '/auth/2fa/setup',
    headers: { authorization: `Bearer ${adminToken}` },
  });
  const adminSecret = adminSetup.json().secret;
  const adminCode = totpAt(adminSecret, Math.floor(Date.now() / 30_000));
  await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { code: adminCode },
  });

  const adminKillOk = await app.inject({
    method: 'POST',
    url: '/admin/kill-switch',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'x-admin-totp': adminCode,
    },
    payload: { enabled: true, reason: 'Planned maintenance' },
  });
  assert.equal(adminKillOk.statusCode, 200);
  assert.equal(adminKillOk.json().platformKilled, true);

  const adminOverview = await app.inject({
    method: 'GET',
    url: '/admin/overview',
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminOverview.statusCode, 200);
  assert.equal(adminOverview.json().platformKilled, true);
  assert.equal(adminOverview.json().auditLog[0].action, 'PLATFORM_KILL_SWITCH_ON');
});

test('onboarding, exchange key validation, cross-user isolation, and telegram /closeall 2FA', async (t) => {
  const store = new MemoryApiStore();
  const app = await createApi(async () => {}, 'silent', {
    store,
    auth: { sendEmail: async () => {} },
    trading: {
      keyProvider: makeKeyProvider(),
      telegramServiceSecret: 'tg-secret',
    },
  });
  t.after(() => app.close());

  const regA = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'trader1@example.com', password: 'Password123!' },
  });
  const tokenA = regA.json().sessionToken;

  const regB = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: 'trader2@example.com', password: 'Password123!' },
  });
  const tokenB = regB.json().sessionToken;

  // Quiz & disclosure
  const quiz = await app.inject({
    method: 'POST',
    url: '/onboarding/quiz',
    headers: { authorization: `Bearer ${tokenA}` },
    payload: { answers: [2, 2, 2, 2, 2] },
  });
  assert.equal(quiz.statusCode, 200);
  assert.equal(quiz.json().profile, 'balanced');

  // Exchange connection rejects withdrawal-enabled Bybit key
  const badKey = await app.inject({
    method: 'POST',
    url: '/accounts',
    headers: { authorization: `Bearer ${tokenA}` },
    payload: {
      venue: 'bybit',
      mode: 'sandbox',
      label: 'Bybit Testnet',
      apiKey: 'k',
      secret: 's',
      permissionProbe: {
        result: {
          readOnly: 0,
          permissions: { Spot: ['SpotTrade'], Wallet: ['Withdraw'] },
        },
      },
    },
  });
  assert.equal(badKey.statusCode, 400);

  // Valid trade-only Bybit key succeeds and never returns secret
  const goodKey = await app.inject({
    method: 'POST',
    url: '/accounts',
    headers: { authorization: `Bearer ${tokenA}` },
    payload: {
      venue: 'bybit',
      mode: 'sandbox',
      label: 'Bybit Testnet',
      apiKey: 'my-secret-key',
      secret: 'my-secret-value',
      permissionProbe: {
        result: {
          readOnly: 0,
          permissions: { Spot: ['SpotTrade'], Wallet: [] },
        },
      },
    },
  });
  assert.equal(goodKey.statusCode, 201);
  const sandboxAccount = goodKey.json().account;
  assert.equal(JSON.stringify(sandboxAccount).includes('my-secret'), false);

  // Creating sandbox bot fails before paperCompleted + disclosure + 2FA
  const liveBlocked = await app.inject({
    method: 'POST',
    url: '/bots',
    headers: { authorization: `Bearer ${tokenA}` },
    payload: {
      accountId: sandboxAccount.id,
      strategySlug: 'donchian',
      timeframe: '1h',
      params: { period: 20, atrPeriod: 14, atrMultiplier: 2 },
    },
  });
  assert.equal(liveBlocked.statusCode, 403);

  // Paper bot on default paper account succeeds
  const accountsA = await app.inject({
    method: 'GET',
    url: '/accounts',
    headers: { authorization: `Bearer ${tokenA}` },
  });
  const paperAcc = accountsA
    .json()
    .accounts.find((a) => a.mode === 'paper');
  const botRes = await app.inject({
    method: 'POST',
    url: '/bots',
    headers: { authorization: `Bearer ${tokenA}` },
    payload: {
      accountId: paperAcc.id,
      strategySlug: 'donchian',
      timeframe: '1h',
      params: { period: 20, atrPeriod: 14, atrMultiplier: 2 },
    },
  });
  assert.equal(botRes.statusCode, 201);
  const botId = botRes.json().bot.id;

  // Cross-user isolation: user B cannot pause user A's bot
  const crossPause = await app.inject({
    method: 'PATCH',
    url: `/bots/${botId}/status`,
    headers: { authorization: `Bearer ${tokenB}` },
    payload: { status: 'running' },
  });
  assert.equal(crossPause.statusCode, 404);

  // Telegram link + /closeall requires 2FA
  const linkCodeRes = await app.inject({
    method: 'POST',
    url: '/telegram/link-code',
    headers: { authorization: `Bearer ${tokenA}` },
  });
  const { linkCode } = linkCodeRes.json();
  const linkRes = await app.inject({
    method: 'POST',
    url: '/telegram/link',
    headers: { 'x-telegram-secret': 'tg-secret' },
    payload: { code: linkCode, chatId: '123456' },
  });
  assert.equal(linkRes.statusCode, 200);

  const closeNo2fa = await app.inject({
    method: 'POST',
    url: '/telegram/command',
    headers: { 'x-telegram-secret': 'tg-secret' },
    payload: { chatId: '123456', command: 'closeall', confirmed: true },
  });
  assert.equal(closeNo2fa.statusCode, 401);

  // Enable 2FA for user A and retry /closeall
  const setup2fa = await app.inject({
    method: 'POST',
    url: '/auth/2fa/setup',
    headers: { authorization: `Bearer ${tokenA}` },
  });
  const totpSecret = setup2fa.json().secret;
  const code = totpAt(totpSecret, Math.floor(Date.now() / 30_000));
  await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    headers: { authorization: `Bearer ${tokenA}` },
    payload: { code },
  });

  const closeOk = await app.inject({
    method: 'POST',
    url: '/telegram/command',
    headers: { 'x-telegram-secret': 'tg-secret' },
    payload: {
      chatId: '123456',
      command: 'closeall',
      confirmed: true,
      totpCode: code,
    },
  });
  assert.equal(closeOk.statusCode, 200);
});
