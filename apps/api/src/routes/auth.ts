import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OAuth2Client } from 'google-auth-library';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashPassword,
  hashToken,
  randomToken,
  totpUri,
  verifyPassword,
  verifyTotp,
} from '../crypto.js';
import type { ApiStore, UserRecord } from '../store.js';
import type { createAuthGuards } from '../auth-middleware.js';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
  recoveryCode: z.string().optional(),
});

const googleSchema = z.object({ idToken: z.string().min(1) });
const googleClient = new OAuth2Client();
async function verifiedGoogleIdentity(idToken: string) {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new Error('Google sign-in is not configured');
  const ticket = await googleClient.verifyIdToken({ idToken, audience });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email || !payload.email_verified ||
      !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) {
    throw new Error('Invalid Google identity');
  }
  return { email: payload.email, sub: payload.sub };
}
async function sendAuthEmail(to: string, subject: string, url: string) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_EMAIL_FROM;
  if (!key || !from) throw new Error('Email delivery is not configured');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text: url }),
  });
  if (!response.ok) throw new Error('Email delivery failed');
}

const tokenSchema = z.object({ token: z.string().min(1) });
const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(128),
});
const totpCodeSchema = z.object({ code: z.string().min(6).max(16) });

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    emailVerified: Boolean(user.emailVerifiedAt),
    totpEnabled: user.totpEnabled,
    riskProfile: user.riskProfile,
    paperCompleted: Boolean(user.paperCompletedAt),
    disclosedAt: user.disclosedAt?.toISOString() ?? null,
    disclosureVersion: user.disclosureVersion,
    liveUnlocked: Boolean(
      user.paperCompletedAt && user.disclosedAt && user.totpEnabled,
    ),
  };
}

export interface AuthRouteOptions {
  verifyGoogleToken?: (idToken: string) => Promise<{ email: string; sub: string }>;
  sendEmail?: (to: string, subject: string, url: string) => Promise<void>;
}
export function registerAuthRoutes(
  app: FastifyInstance,
  store: ApiStore,
  guards: ReturnType<typeof createAuthGuards>,
  options: AuthRouteOptions = {},
) {
  const verifyGoogle = options.verifyGoogleToken ?? verifiedGoogleIdentity;
  const sendEmail = options.sendEmail ?? sendAuthEmail;
  const sessionTtlMs = 7 * 24 * 60 * 60 * 1000;

  async function issueSession(userId: string, rotatedFrom?: string | null) {
    const rawToken = randomToken(32);
    const session = await store.createSession({
      userId,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + sessionTtlMs),
      rotatedFrom: rotatedFrom ?? null,
    });
    return { rawToken, session };
  }

  app.post('/auth/register', async (req, res) => {
    if (!options.sendEmail && (!process.env.RESEND_API_KEY || !process.env.AUTH_EMAIL_FROM)) {
      return res.code(503).send({ error: 'Registration email is unavailable' });
    }
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid registration payload' });
    }
    const existing = await store.findUserByEmail(parsed.data.email);
    if (existing) {
      return res.code(409).send({ error: 'Email already registered' });
    }
    const passwordHash = await hashPassword(parsed.data.password);
    const user = await store.createUser({
      email: parsed.data.email,
      passwordHash,
    });
    const verifyToken = randomToken(24);
    await store.createAuthToken({
      userId: user.id,
      kind: 'email_verify',
      tokenHash: hashToken(verifyToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    await sendEmail(user.email, 'Verify your Plexi email', `${process.env.WEB_URL ?? 'http://localhost:3000'}/onboarding?verify=${encodeURIComponent(verifyToken)}`);
    const { rawToken } = await issueSession(user.id);
    return res.code(201).send({
      user: sanitizeUser(user),
      sessionToken: rawToken,
    });
  });

  app.post('/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid login payload' });
    }
    const user = await store.findUserByEmail(parsed.data.email);
    if (
      !user ||
      !user.passwordHash ||
      !(await verifyPassword(parsed.data.password, user.passwordHash))
    ) {
      return res.code(401).send({ error: 'Invalid email or password' });
    }
    if (user.totpEnabled) {
      let ok = false;
      if (parsed.data.totpCode && user.totpSecret) {
        ok = verifyTotp(user.totpSecret, parsed.data.totpCode);
      } else if (parsed.data.recoveryCode) {
        ok = await store.consumeRecoveryCode(
          user.id,
          hashToken(parsed.data.recoveryCode.trim().toUpperCase()),
        );
      }
      if (!ok) {
        return res.code(401).send({ error: '2FA code required or invalid' });
      }
    }
    const { rawToken } = await issueSession(user.id);
    return res.send({
      user: sanitizeUser(user),
      sessionToken: rawToken,
    });
  });

  app.post('/auth/google', async (req, res) => {
    const parsed = googleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid Google sign-in payload' });
    }
    let identity: { email: string; sub: string };
    try { identity = await verifyGoogle(parsed.data.idToken); }
    catch { return res.code(401).send({ error: 'Invalid Google identity' }); }
    let user = await store.findUserByGoogleSub(identity.sub);
    if (!user) {
      const byEmail = await store.findUserByEmail(identity.email);
      if (byEmail) {
        return res.code(409).send({ error: 'Sign in first to link this Google account' });
      } else {
        user = await store.createUser({
          email: identity.email,
          googleSub: identity.sub,
          emailVerifiedAt: new Date(),
        });
      }
    }
    const { rawToken } = await issueSession(user.id);
    return res.send({ user: sanitizeUser(user), sessionToken: rawToken });
  });
  app.post('/auth/google/link', { preHandler: guards.requireAuth }, async (req, res) => {
    const parsed = googleSchema.safeParse(req.body);
    if (!parsed.success) return res.code(400).send({ error: 'Invalid Google token' });
    let identity: { email: string; sub: string };
    try { identity = await verifyGoogle(parsed.data.idToken); }
    catch { return res.code(401).send({ error: 'Invalid Google identity' }); }
    if (identity.email.toLowerCase() !== req.auth!.user.email.toLowerCase()) return res.code(403).send({ error: 'Email mismatch' });
    const existing = await store.findUserByGoogleSub(identity.sub);
    if (existing && existing.id !== req.auth!.user.id) return res.code(409).send({ error: 'Google account already linked' });
    await store.linkGoogleSub(req.auth!.user.id, identity.sub);
    await store.verifyEmail(req.auth!.user.id);
    return res.send({ ok: true });
  });

  app.post(
    '/auth/logout',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      await store.revokeSession(req.auth!.session.id);
      return res.send({ ok: true });
    },
  );

  app.post(
    '/auth/rotate',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const oldSession = req.auth!.session;
      await store.revokeSession(oldSession.id);
      const { rawToken } = await issueSession(req.auth!.user.id, oldSession.id);
      return res.send({ sessionToken: rawToken });
    },
  );

  app.post('/auth/verify-email', async (req, res) => {
    const parsed = tokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid token' });
    }
    const userId = await store.consumeAuthToken(
      'email_verify',
      hashToken(parsed.data.token),
    );
    if (!userId) {
      return res.code(400).send({ error: 'Invalid or expired verification token' });
    }
    await store.verifyEmail(userId);
    return res.send({ ok: true });
  });

  app.post('/auth/resend-verification', async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) return res.code(400).send({ error: 'Invalid email' });
    const user = await store.findUserByEmail(parsed.data.email);
    if (user && !user.emailVerifiedAt) {
      const token = randomToken(24);
      await store.createAuthToken({ userId: user.id, kind: 'email_verify', tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) });
      try { await sendEmail(user.email, 'Verify your Plexi email', `${process.env.WEB_URL ?? 'http://localhost:3000'}/onboarding?verify=${encodeURIComponent(token)}`); }
      catch { /* Keep the response indistinguishable for unknown addresses. */ }
    }
    return res.send({ ok: true });
  });

  app.post('/auth/forgot-password', async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid email' });
    }
    const user = await store.findUserByEmail(parsed.data.email);
    let resetToken: string | undefined;
    if (user) {
      resetToken = randomToken(24);
      await store.createAuthToken({
        userId: user.id,
        kind: 'password_reset',
        tokenHash: hashToken(resetToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
      try {
        await sendEmail(user.email, 'Reset your Plexi password', `${process.env.WEB_URL ?? 'http://localhost:3000'}/onboarding?reset=${encodeURIComponent(resetToken)}`);
      } catch { /* Keep the response indistinguishable for unknown addresses. */ }
    }
    return res.send({ ok: true });
  });

  app.post('/auth/reset-password', async (req, res) => {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid reset payload' });
    }
    const userId = await store.consumeAuthToken(
      'password_reset',
      hashToken(parsed.data.token),
    );
    if (!userId) {
      return res.code(400).send({ error: 'Invalid or expired reset token' });
    }
    await store.updatePassword(userId, await hashPassword(parsed.data.password));
    await store.revokeAllUserSessions(userId);
    return res.send({ ok: true });
  });

  app.post(
    '/auth/2fa/setup',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const secret = generateTotpSecret();
      await store.setTotpSecret(req.auth!.user.id, secret);
      return res.send({
        secret,
        otpauthUri: totpUri(req.auth!.user.email, secret),
      });
    },
  );

  app.post(
    '/auth/2fa/verify',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = totpCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid 2FA code' });
      }
      const user = req.auth!.user;
      if (!user.totpSecret || !verifyTotp(user.totpSecret, parsed.data.code)) {
        return res.code(400).send({ error: 'Invalid 2FA verification code' });
      }
      await store.enableTotp(user.id);
      const recoveryCodes = generateRecoveryCodes(8);
      await store.replaceRecoveryCodes(
        user.id,
        recoveryCodes.map((c) => hashToken(c)),
      );
      return res.send({ ok: true, recoveryCodes });
    },
  );

  app.post(
    '/auth/2fa/disable',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = totpCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid 2FA code' });
      }
      const user = req.auth!.user;
      if (!user.totpSecret || !verifyTotp(user.totpSecret, parsed.data.code)) {
        return res.code(400).send({ error: 'Invalid 2FA code' });
      }
      await store.disableTotp(user.id);
      return res.send({ ok: true });
    },
  );

  app.get('/auth/me', { preHandler: guards.requireAuth }, async (req, res) => {
    return res.send({ user: sanitizeUser(req.auth!.user) });
  });
}
