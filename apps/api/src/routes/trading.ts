import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  credentialKeyProvider,
  encrypt,
  type KeyProvider,
} from '@plexi/core';
import { assertTradeOnly } from '@plexi/exchange';
import { hashToken, randomToken, verifyTotp } from '../crypto.js';
import type { ApiStore, RiskProfile } from '../store.js';
import type { createAuthGuards } from '../auth-middleware.js';
import { EntitlementService } from '../billing/entitlements.js';

const quizSchema = z.object({
  answers: z.array(z.number().int().min(1).max(3)).length(5),
});

const disclosureSchema = z.object({
  version: z.string().min(1).max(32),
  accepted: z.literal(true),
});

const connectAccountSchema = z.object({
  venue: z.enum(['bybit', 'okx', 'solana_jupiter', 'simulated']),
  mode: z.enum(['paper', 'sandbox']),
  label: z.string().min(1).max(64),
  apiKey: z.string().optional(),
  secret: z.string().optional(),
  password: z.string().optional(),
  publicKey: z.string().optional(),
  permissionProbe: z.unknown().optional(),
});

const createBotSchema = z.object({
  accountId: z.string().uuid(),
  strategySlug: z.enum([
    'donchian',
    'trend',
    'grid',
    'mean_reversion',
    'cezlsma',
    'lrcutb',
    'bbrsi',
    'two_ma_aos',
    'meme_momentum',
    'meme_sniper_pullback',
  ]),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']),
  params: z.record(z.string(), z.unknown()),
});

const botStatusSchema = z.object({
  status: z.enum(['running', 'paused']),
});

const riskSettingsSchema = z.object({
  dailyLossPercent: z.number().positive().max(25),
  riskPercent: z.number().positive().max(10),
  maxOpenTrades: z.number().int().min(1).max(25),
});

const killSwitchSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().min(1).max(200),
  botId: z.string().uuid().optional(),
});

const journalNoteSchema = z.object({
  positionId: z.string().uuid(),
  note: z.string().min(1).max(2000),
  tags: z.array(z.string().min(1).max(32)).max(10).default([]),
});

const telegramSettingsSchema = z.object({
  tradeOpened: z.boolean(),
  tradeClosed: z.boolean(),
  partialTaken: z.boolean(),
  slMoved: z.boolean(),
  dailySummary: z.boolean(),
  drawdownWarning: z.boolean(),
  killSwitch: z.boolean(),
});

export interface TradingRouteOptions {
  keyProvider?: KeyProvider;
  researchUrl?: string;
  telegramServiceSecret?: string;
  verifyExchangePermissions?: (
    venue: 'bybit' | 'okx',
    probe: unknown,
  ) => Promise<void>;
}

const PRESETS: Record<
  RiskProfile,
  { dailyLossPercent: number; riskPercent: number; maxOpenTrades: number }
> = {
  conservative: { dailyLossPercent: 2, riskPercent: 0.5, maxOpenTrades: 2 },
  balanced: { dailyLossPercent: 3, riskPercent: 1, maxOpenTrades: 3 },
  aggressive: { dailyLossPercent: 5, riskPercent: 2, maxOpenTrades: 5 },
};

export function scoreQuiz(answers: number[]): RiskProfile {
  const total = answers.reduce((a, b) => a + b, 0);
  if (total <= 7) return 'conservative';
  if (total <= 11) return 'balanced';
  return 'aggressive';
}

export function registerTradingRoutes(
  app: FastifyInstance,
  store: ApiStore,
  guards: ReturnType<typeof createAuthGuards>,
  options: TradingRouteOptions = {},
) {
  const getKeyProvider = (): KeyProvider => {
    if (options.keyProvider) return options.keyProvider;
    return credentialKeyProvider(process.env);
  };
  const entitlements = new EntitlementService(store);

  app.post(
    '/onboarding/quiz',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = quizSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: '5 quiz answers (1-3) required' });
      }
      const profile = scoreQuiz(parsed.data.answers);
      await store.setRiskProfile(req.auth!.user.id, profile);
      const settings = await store.upsertRiskSettings(
        req.auth!.user.id,
        PRESETS[profile],
      );
      return res.send({ profile, riskSettings: settings });
    },
  );

  app.post(
    '/onboarding/disclosure',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = disclosureSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Disclosure acceptance required' });
      }
      await store.setDisclosure(req.auth!.user.id, parsed.data.version);
      return res.send({ ok: true, version: parsed.data.version });
    },
  );

  app.post(
    '/onboarding/complete-paper',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      await store.markPaperCompleted(req.auth!.user.id);
      return res.send({ ok: true });
    },
  );

  app.get(
    '/accounts',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const accounts = await store.listExchangeAccounts(req.auth!.user.id);
      return res.send({ accounts });
    },
  );

  app.post(
    '/accounts',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = connectAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid exchange account payload' });
      }
      const data = parsed.data;
      if (data.mode === 'sandbox') {
        const exCheck = await entitlements.canConnectExchange(req.auth!.user.id);
        if (!exCheck.allowed) {
          return res.code(403).send({ error: exCheck.reason });
        }
        if (data.venue === 'simulated') {
          return res
            .code(400)
            .send({ error: 'Sandbox mode requires a real exchange venue' });
        }
        if (data.venue === 'solana_jupiter') {
          const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
          if (!data.publicKey || !base58.test(data.publicKey)) {
            return res
              .code(400)
              .send({ error: 'Valid Solana base58 wallet public key required' });
          }
        } else {
          if (!data.apiKey || !data.secret) {
            return res
              .code(400)
              .send({ error: 'API key and secret are required' });
          }
          try {
            if (options.verifyExchangePermissions) {
              await options.verifyExchangePermissions(
                data.venue,
                data.permissionProbe,
              );
            } else {
              assertTradeOnly(data.venue, data.permissionProbe);
            }
          } catch (err) {
            return res.code(400).send({
              error:
                err instanceof Error
                  ? err.message
                  : 'Trade-only exchange key without withdrawal permission is required',
            });
          }
        }
      }

      const accountId = randomUUID();
      let envelope;
      if (data.mode === 'sandbox' && data.apiKey && data.secret) {
        const provider = getKeyProvider();
        const secretBuf = Buffer.from(
          JSON.stringify({
            venue: data.venue,
            apiKey: data.apiKey,
            secret: data.secret,
            password: data.password,
          }),
          'utf8',
        );
        try {
          envelope = encrypt(secretBuf, accountId, provider);
        } finally {
          secretBuf.fill(0);
        }
      }

      const account = await store.createExchangeAccount({
        id: accountId,
        userId: req.auth!.user.id,
        venue: data.venue,
        mode: data.mode,
        label: data.label,
        envelope,
      });

      return res.code(201).send({ account });
    },
  );

  app.get(
    '/strategies',
    { preHandler: guards.requireAuth },
    async (_req, res) => {
      const strategies = await store.listStrategies();
      return res.send({ strategies });
    },
  );

  app.get('/bots', { preHandler: guards.requireAuth }, async (req, res) => {
    const bots = await store.listBots(req.auth!.user.id);
    return res.send({ bots });
  });

  app.post('/bots', { preHandler: guards.requireAuth }, async (req, res) => {
    const parsed = createBotSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid bot configuration' });
    }
    const accounts = await store.listExchangeAccounts(req.auth!.user.id);
    const account = accounts.find((a) => a.id === parsed.data.accountId);
    if (!account) {
      return res.code(404).send({ error: 'Exchange account not found' });
    }
    const entCheck = await entitlements.canCreateBot(
      req.auth!.user.id,
      account.mode,
    );
    if (!entCheck.allowed) {
      return res.code(403).send({ error: entCheck.reason });
    }
    const user = req.auth!.user;
    if (
      account.mode !== 'paper' &&
      (!user.paperCompletedAt || !user.disclosedAt || !user.totpEnabled)
    ) {
      return res.code(403).send({
        error:
          'Live/sandbox bots require completed paper period, accepted disclosures, and 2FA enabled',
      });
    }
    const bot = await store.createBot({
      userId: user.id,
      accountId: parsed.data.accountId,
      strategySlug: parsed.data.strategySlug,
      timeframe: parsed.data.timeframe,
      params: parsed.data.params,
    });
    return res.code(201).send({ bot });
  });

  app.patch(
    '/bots/:id/status',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = botStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid status' });
      }
      const { id } = req.params as { id: string };
      const bots = await store.listBots(req.auth!.user.id);
      const target = bots.find((b) => b.id === id);
      if (!target) {
        return res.code(404).send({ error: 'Bot not found' });
      }
      const user = req.auth!.user;
      if (
        parsed.data.status === 'running' &&
        target.mode !== 'paper' &&
        (!user.paperCompletedAt || !user.disclosedAt || !user.totpEnabled)
      ) {
        return res.code(403).send({
          error:
            'Live/sandbox bots require completed paper period, accepted disclosures, and 2FA enabled',
        });
      }
      const updated = await store.updateBotStatus(
        user.id,
        id,
        parsed.data.status,
      );
      return res.send({ bot: updated });
    },
  );

  app.get(
    '/dashboard',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const userId = req.auth!.user.id;
      const [bots, positions, fills, equityCurve, accounts] = await Promise.all(
        [
          store.listBots(userId),
          store.listPositions(userId),
          store.listFills(userId),
          store.listEquitySnapshots(userId),
          store.listExchangeAccounts(userId),
        ],
      );
      const latestEquity = equityCurve.at(-1)?.equity ?? 10000;
      const startEquity = equityCurve[0]?.equity ?? latestEquity;
      return res.send({
        summary: {
          equity: latestEquity,
          dailyPnl: Number((latestEquity - startEquity).toFixed(2)),
          openPositions: positions.length,
          runningBots: bots.filter((b) => b.status === 'running').length,
        },
        accounts,
        bots,
        positions,
        fills,
        equityCurve,
      });
    },
  );

  app.get(
    '/risk-settings',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const settings = await store.getRiskSettings(req.auth!.user.id);
      return res.send({ settings });
    },
  );

  app.put(
    '/risk-settings',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = riskSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid risk settings' });
      }
      const settings = await store.upsertRiskSettings(
        req.auth!.user.id,
        parsed.data,
      );
      return res.send({ settings });
    },
  );

  app.post(
    '/kill-switch',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = killSwitchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid kill switch payload' });
      }
      await store.recordKillSwitch({
        userId: req.auth!.user.id,
        scope: parsed.data.botId ? 'bot' : 'user',
        enabled: parsed.data.enabled,
        reason: parsed.data.reason,
        botId: parsed.data.botId,
      });
      return res.send({ ok: true });
    },
  );

  app.get(
    '/journal',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const notes = await store.listJournalNotes(req.auth!.user.id);
      return res.send({ notes });
    },
  );

  app.post(
    '/journal',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = journalNoteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid journal note' });
      }
      const note = await store.createJournalNote({
        userId: req.auth!.user.id,
        ...parsed.data,
      });
      return res.code(201).send({ note });
    },
  );

  app.post(
    '/backtest',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const btCheck = await entitlements.canRunBacktest(req.auth!.user.id);
      if (!btCheck.allowed) {
        return res.code(403).send({ error: btCheck.reason });
      }
      await store.incrementDailyBacktestCount(req.auth!.user.id);
      const researchUrl = options.researchUrl ?? process.env.RESEARCH_URL;
      if (!researchUrl) {
        return res.code(503).send({ error: 'Research service unavailable' });
      }
      try {
        const upstream = await fetch(`${researchUrl}/backtest`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(req.body),
        });
        const data = await upstream.json();
        return res.code(upstream.status).send(data);
      } catch {
        return res.code(502).send({ error: 'Research service error' });
      }
    },
  );

  app.post(
    '/telegram/link-code',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const code = randomToken(12);
      await store.createAuthToken({
        userId: req.auth!.user.id,
        kind: 'telegram_link',
        tokenHash: hashToken(code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
      return res.send({ linkCode: code, expiresInSeconds: 600 });
    },
  );

  app.get(
    '/telegram/settings',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const [link, settings] = await Promise.all([
        store.getTelegramLink(req.auth!.user.id),
        store.getTelegramSettings(req.auth!.user.id),
      ]);
      return res.send({ linked: Boolean(link), settings });
    },
  );

  app.put(
    '/telegram/settings',
    { preHandler: guards.requireAuth },
    async (req, res) => {
      const parsed = telegramSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid notification settings' });
      }
      const settings = await store.upsertTelegramSettings(
        req.auth!.user.id,
        parsed.data,
      );
      return res.send({ settings });
    },
  );

  // Internal bridge for Telegram bot service
  app.post('/telegram/link', async (req, res) => {
    const secret = options.telegramServiceSecret ?? process.env.TELEGRAM_BRIDGE_SECRET;
    if (secret && req.headers['x-telegram-secret'] !== secret) {
      return res.code(401).send({ error: 'Unauthorized bridge request' });
    }
    const parsed = z
      .object({ code: z.string().min(1), chatId: z.string().min(1) })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid link payload' });
    }
    const userId = await store.consumeAuthToken(
      'telegram_link',
      hashToken(parsed.data.code),
    );
    if (!userId) {
      return res.code(400).send({ error: 'Invalid or expired link code' });
    }
    await store.linkTelegramChat(userId, parsed.data.chatId);
    return res.send({ ok: true });
  });

  app.post('/telegram/command', async (req, res) => {
    const secret = options.telegramServiceSecret ?? process.env.TELEGRAM_BRIDGE_SECRET;
    if (secret && req.headers['x-telegram-secret'] !== secret) {
      return res.code(401).send({ error: 'Unauthorized bridge request' });
    }
    const parsed = z
      .object({
        chatId: z.string().min(1),
        command: z.enum([
          'status',
          'positions',
          'pnl',
          'pause',
          'resume',
          'strategies',
          'closeall',
        ]),
        totpCode: z.string().optional(),
        confirmed: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.code(400).send({ error: 'Invalid command' });
    }
    const user = await store.findUserByTelegramChat(parsed.data.chatId);
    if (!user) {
      return res.code(404).send({ error: 'Telegram account not linked' });
    }
    const { command } = parsed.data;
    if (command === 'status') {
      const bots = await store.listBots(user.id);
      return res.send({
        bots: bots.map((b) => ({
          id: b.id,
          strategy: b.strategySlug,
          status: b.status,
          mode: b.mode,
        })),
      });
    }
    if (command === 'positions') {
      const positions = await store.listPositions(user.id);
      return res.send({ positions });
    }
    if (command === 'pnl') {
      const equity = await store.listEquitySnapshots(user.id);
      const latest = equity.at(-1)?.equity ?? 10000;
      const start = equity[0]?.equity ?? latest;
      return res.send({ equity: latest, dailyPnl: Number((latest - start).toFixed(2)) });
    }
    if (command === 'strategies') {
      const strategies = await store.listStrategies();
      return res.send({ strategies });
    }
    if (command === 'pause' || command === 'resume') {
      const bots = await store.listBots(user.id);
      const next = command === 'pause' ? 'paused' : 'running';
      for (const b of bots) {
        if (next === 'running' && b.mode !== 'paper' && !user.totpEnabled) {
          continue;
        }
        await store.updateBotStatus(user.id, b.id, next);
      }
      return res.send({ ok: true, status: next });
    }
    if (command === 'closeall') {
      if (!parsed.data.confirmed) {
        return res.code(400).send({ error: 'Confirmation required for /closeall' });
      }
      if (!user.totpEnabled || !user.totpSecret || !parsed.data.totpCode || !verifyTotp(user.totpSecret, parsed.data.totpCode)) {
        return res.code(401).send({ error: 'Valid 2FA code required for /closeall' });
      }
      const pausedCount = await store.closeAllBotsAndPositions(user.id);
      await store.recordKillSwitch({
        userId: user.id,
        scope: 'user',
        enabled: true,
        reason: 'Telegram /closeall',
      });
      return res.send({ ok: true, pausedCount });
    }
    return res.code(400).send({ error: 'Unsupported command' });
  });

  app.get(
    '/admin/users',
    { preHandler: guards.requireAdmin },
    async (_req, res) => {
      const users = await store.listUsers();
      return res.send({
        users: users.map((u) => ({
          id: u.id,
          email: u.email,
          role: u.role,
          totpEnabled: u.totpEnabled,
          riskProfile: u.riskProfile,
          createdAt: u.createdAt,
        })),
      });
    },
  );

  app.get(
    '/admin/overview',
    { preHandler: guards.requireAdmin },
    async (_req, res) => {
      const [users, platformKilled, auditLog] = await Promise.all([
        store.listUsers(),
        store.getPlatformKillSwitch(),
        store.listAuditLog(),
      ]);
      return res.send({
        platformKilled,
        users: users.map((u) => ({
          id: u.id,
          email: u.email,
          role: u.role,
          totpEnabled: u.totpEnabled,
          riskProfile: u.riskProfile,
          createdAt: u.createdAt,
        })),
        auditLog,
      });
    },
  );

  app.post(
    '/admin/kill-switch',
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
        return res
          .code(403)
          .send({ error: 'Admin 2FA verification (x-admin-totp) required' });
      }
      const parsed = z
        .object({ enabled: z.boolean(), reason: z.string().min(1).max(200) })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid kill switch payload' });
      }
      await store.recordKillSwitch({
        userId: admin.id,
        scope: 'platform',
        enabled: parsed.data.enabled,
        reason: parsed.data.reason,
      });
      const entry = await store.recordAuditLog({
        userId: admin.id,
        action: parsed.data.enabled
          ? 'PLATFORM_KILL_SWITCH_ON'
          : 'PLATFORM_KILL_SWITCH_OFF',
        details: { scope: 'platform:all', reason: parsed.data.reason },
      });
      return res.send({
        ok: true,
        platformKilled: parsed.data.enabled,
        auditEntry: entry,
      });
    },
  );

  app.post(
    '/admin/users/:id/kill-switch',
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
        return res
          .code(403)
          .send({ error: 'Admin 2FA verification (x-admin-totp) required' });
      }
      const parsed = z
        .object({ enabled: z.boolean(), reason: z.string().min(1).max(200) })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.code(400).send({ error: 'Invalid payload' });
      }
      const { id } = req.params as { id: string };
      await store.recordKillSwitch({
        userId: id,
        scope: 'user',
        enabled: parsed.data.enabled,
        reason: parsed.data.reason,
      });
      const entry = await store.recordAuditLog({
        userId: admin.id,
        action: parsed.data.enabled
          ? 'USER_KILL_SWITCH_ON'
          : 'USER_KILL_SWITCH_OFF',
        details: { targetUserId: id, reason: parsed.data.reason },
      });
      return res.send({ ok: true, auditEntry: entry });
    },
  );
}
