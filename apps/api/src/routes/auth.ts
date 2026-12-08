import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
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

const googleSchema = z.object({
  email: z.string().email(),
  googleSub: z.string().min(1),
});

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

export function registerAuthRoutes(
  app: FastifyInstance,
  store: ApiStore,
  guards: ReturnType<typeof createAuthGuards>,
) {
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
    const { rawToken } = await issueSession(user.id);
    return res.code(201).send({
      user: sanitizeUser(user),
      sessionToken: rawToken,
      verificationToken: verifyToken,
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
    let user = await store.findUserByGoogleSub(parsed.data.googleSub);
    if (!user) {
      const byEmail = await store.findUserByEmail(parsed.data.email);
      if (byEmail) {
        await store.linkGoogleSub(byEmail.id, parsed.data.googleSub);
        await store.verifyEmail(byEmail.id);
        user = (await store.findUserById(byEmail.id))!;
      } else {
        user = await store.createUser({
          email: parsed.data.email,
          googleSub: parsed.data.googleSub,
          emailVerifiedAt: new Date(),
        });
      }
    }
    const { rawToken } = await issueSession(user.id);
    return res.send({ user: sanitizeUser(user), sessionToken: rawToken });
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
    }
    return res.send({ ok: true, resetToken });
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
