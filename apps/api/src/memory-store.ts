import { randomUUID } from 'node:crypto';
import type { Envelope } from '@plexi/core';
import type {
  ApiStore,
  AuditLogRecord,
  BotRecord,
  EquityPoint,
  ExchangeAccountRecord,
  FillRecord,
  JournalNoteRecord,
  PositionRecord,
  RiskProfile,
  RiskSettingsRecord,
  SessionRecord,
  StrategyRecord,
  TelegramLinkRecord,
  TelegramSettingsRecord,
  UserRecord,
  UserRole,
} from './store.js';

interface StoredAuthToken {
  userId: string;
  kind: 'email_verify' | 'password_reset' | 'telegram_link';
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

interface StoredRecoveryCode {
  userId: string;
  codeHash: string;
  usedAt: Date | null;
}

export class MemoryApiStore implements ApiStore {
  private users = new Map<string, UserRecord>();
  private sessions = new Map<string, SessionRecord>();
  private authTokens: StoredAuthToken[] = [];
  private recoveryCodes: StoredRecoveryCode[] = [];
  private riskSettings = new Map<string, RiskSettingsRecord>();
  private accounts = new Map<string, ExchangeAccountRecord>();
  private credentials = new Map<string, Envelope>();
  private strategies: StrategyRecord[] = [
    { id: '00000000-0000-4000-8000-000000000003', slug: 'donchian', name: 'Donchian breakout' },
    { id: '00000000-0000-4000-8000-000000000006', slug: 'trend', name: 'EMA trend following' },
    { id: '00000000-0000-4000-8000-000000000007', slug: 'grid', name: 'Capped grid / DCA' },
    { id: '00000000-0000-4000-8000-000000000008', slug: 'mean_reversion', name: 'Mean reversion' },
    { id: '00000000-0000-4000-8000-000000000009', slug: 'cezlsma', name: 'CEZLSMA (Chandelier + ZLSMA)' },
    { id: '00000000-0000-4000-8000-000000000010', slug: 'lrcutb', name: 'LRCUTB (LinReg + UT Bot)' },
    { id: '00000000-0000-4000-8000-000000000011', slug: 'bbrsi', name: 'BBRSI (Bollinger + RSI)' },
    { id: '00000000-0000-4000-8000-000000000012', slug: 'two_ma_aos', name: '2MAAOS (Dual MA + Andean)' },
    { id: '00000000-0000-4000-8000-000000000013', slug: 'meme_momentum', name: 'Solana Meme Volume Breakout' },
    { id: '00000000-0000-4000-8000-000000000014', slug: 'meme_sniper_pullback', name: 'Solana Meme Sniper Pullback' },
  ];
  private bots = new Map<string, BotRecord>();
  private positions: PositionRecord[] = [];
  private fills: FillRecord[] = [];
  private equity: EquityPoint[] = [];
  private notes: JournalNoteRecord[] = [];
  private telegramLinks = new Map<string, TelegramLinkRecord>();
  private telegramSettings = new Map<string, TelegramSettingsRecord>();
  public notifications: { userId: string; channel: string; message: string }[] = [];
  public killSwitches: { userId: string; scope: string; enabled: boolean; reason: string; botId?: string }[] = [];
  private auditLogs: AuditLogRecord[] = [];

  async createUser(input: {
    email: string;
    passwordHash?: string | null;
    googleSub?: string | null;
    role?: UserRole;
    emailVerifiedAt?: Date | null;
  }): Promise<UserRecord> {
    const email = input.email.toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === email) throw new Error('Email already exists');
    }
    const user: UserRecord = {
      id: randomUUID(),
      email,
      role: input.role ?? 'user',
      passwordHash: input.passwordHash ?? null,
      emailVerifiedAt: input.emailVerifiedAt ?? null,
      googleSub: input.googleSub ?? null,
      totpSecret: null,
      totpEnabled: false,
      riskProfile: null,
      paperCompletedAt: null,
      disclosedAt: null,
      disclosureVersion: null,
      createdAt: new Date(),
    };
    this.users.set(user.id, user);
    // Create default paper account
    const account = await this.createExchangeAccount({
      userId: user.id,
      venue: 'simulated',
      mode: 'paper',
      label: 'Default Paper Account',
    });
    this.equity.push({
      accountId: account.id,
      equity: 10000,
      currency: 'USD',
      createdAt: new Date(),
    });
    return { ...user };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const norm = email.toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === norm) return { ...u };
    }
    return null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async findUserByGoogleSub(sub: string): Promise<UserRecord | null> {
    for (const u of this.users.values()) {
      if (u.googleSub === sub) return { ...u };
    }
    return null;
  }

  async linkGoogleSub(userId: string, sub: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.googleSub = sub;
  }

  async verifyEmail(userId: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.emailVerifiedAt = new Date();
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.passwordHash = passwordHash;
  }

  async setTotpSecret(userId: string, secret: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.totpSecret = secret;
  }

  async enableTotp(userId: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.totpEnabled = true;
  }

  async disableTotp(userId: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) {
      u.totpEnabled = false;
      u.totpSecret = null;
    }
  }

  async setRiskProfile(userId: string, profile: RiskProfile): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.riskProfile = profile;
  }

  async setDisclosure(userId: string, version: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) {
      u.disclosedAt = new Date();
      u.disclosureVersion = version;
    }
  }

  async markPaperCompleted(userId: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.paperCompletedAt = new Date();
  }

  async listUsers(): Promise<UserRecord[]> {
    return Array.from(this.users.values()).map((u) => ({ ...u }));
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    rotatedFrom?: string | null;
  }): Promise<SessionRecord> {
    const session: SessionRecord = {
      id: randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      rotatedFrom: input.rotatedFrom ?? null,
      createdAt: new Date(),
    };
    this.sessions.set(session.id, session);
    return { ...session };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    for (const s of this.sessions.values()) {
      if (s.tokenHash === tokenHash) return { ...s };
    }
    return null;
  }

  async revokeSession(sessionId: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (s) s.revokedAt = new Date();
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    const now = new Date();
    for (const s of this.sessions.values()) {
      if (s.userId === userId && !s.revokedAt) s.revokedAt = now;
    }
  }

  async createAuthToken(input: {
    userId: string;
    kind: 'email_verify' | 'password_reset' | 'telegram_link';
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    this.authTokens.push({
      userId: input.userId,
      kind: input.kind,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      usedAt: null,
    });
  }

  async consumeAuthToken(
    kind: 'email_verify' | 'password_reset' | 'telegram_link',
    tokenHash: string,
  ): Promise<string | null> {
    const now = new Date();
    const found = this.authTokens.find(
      (t) => t.kind === kind && t.tokenHash === tokenHash && !t.usedAt && t.expiresAt > now,
    );
    if (!found) return null;
    found.usedAt = now;
    return found.userId;
  }

  async replaceRecoveryCodes(userId: string, codeHashes: string[]): Promise<void> {
    this.recoveryCodes = this.recoveryCodes.filter((c) => c.userId !== userId);
    for (const codeHash of codeHashes) {
      this.recoveryCodes.push({ userId, codeHash, usedAt: null });
    }
  }

  async consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
    const found = this.recoveryCodes.find(
      (c) => c.userId === userId && c.codeHash === codeHash && !c.usedAt,
    );
    if (!found) return false;
    found.usedAt = new Date();
    return true;
  }

  async getRiskSettings(userId: string): Promise<RiskSettingsRecord> {
    return (
      this.riskSettings.get(userId) ?? {
        userId,
        dailyLossPercent: 3,
        riskPercent: 1,
        maxOpenTrades: 3,
        updatedAt: new Date(),
      }
    );
  }

  async upsertRiskSettings(
    userId: string,
    settings: Omit<RiskSettingsRecord, 'userId' | 'updatedAt'>,
  ): Promise<RiskSettingsRecord> {
    const record: RiskSettingsRecord = {
      userId,
      ...settings,
      updatedAt: new Date(),
    };
    this.riskSettings.set(userId, record);
    return { ...record };
  }

  async recordKillSwitch(input: {
    userId: string;
    scope: 'user' | 'bot' | 'strategy' | 'platform';
    enabled: boolean;
    reason: string;
    botId?: string;
  }): Promise<void> {
    this.killSwitches.push(input);
    if (input.enabled && input.scope === 'user') {
      for (const bot of this.bots.values()) {
        if (bot.userId === input.userId) bot.status = 'paused';
      }
    }
  }

  async listExchangeAccounts(userId: string): Promise<ExchangeAccountRecord[]> {
    return Array.from(this.accounts.values())
      .filter((a) => a.userId === userId)
      .map((a) => ({ ...a }));
  }

  async createExchangeAccount(input: {
    id?: string;
    userId: string;
    venue: string;
    mode: 'paper' | 'sandbox';
    label: string;
    envelope?: Envelope;
  }): Promise<ExchangeAccountRecord> {
    const account: ExchangeAccountRecord = {
      id: input.id ?? randomUUID(),
      userId: input.userId,
      venue: input.venue,
      mode: input.mode,
      label: input.label,
      createdAt: new Date(),
    };
    this.accounts.set(account.id, account);
    if (input.envelope) {
      this.credentials.set(account.id, input.envelope);
    }
    return { ...account };
  }

  getStoredEnvelope(accountId: string): Envelope | undefined {
    return this.credentials.get(accountId);
  }

  async listStrategies(): Promise<StrategyRecord[]> {
    return this.strategies.map((s) => ({ ...s }));
  }

  async listBots(userId: string): Promise<BotRecord[]> {
    return Array.from(this.bots.values())
      .filter((b) => b.userId === userId)
      .map((b) => ({ ...b }));
  }

  async createBot(input: {
    userId: string;
    accountId: string;
    strategySlug: string;
    timeframe: string;
    params: Record<string, unknown>;
  }): Promise<BotRecord> {
    const account = this.accounts.get(input.accountId);
    if (!account || account.userId !== input.userId) {
      throw new Error('Exchange account not found');
    }
    const strategy = this.strategies.find((s) => s.slug === input.strategySlug);
    if (!strategy) throw new Error('Strategy not found');
    const bot: BotRecord = {
      id: randomUUID(),
      userId: input.userId,
      accountId: account.id,
      strategyId: strategy.id,
      strategySlug: strategy.slug,
      strategyName: strategy.name,
      mode: account.mode,
      venue: account.venue,
      timeframe: input.timeframe,
      params: input.params,
      status: 'paused',
      createdAt: new Date(),
    };
    this.bots.set(bot.id, bot);
    return { ...bot };
  }

  async updateBotStatus(
    userId: string,
    botId: string,
    status: 'running' | 'paused',
  ): Promise<BotRecord | null> {
    const bot = this.bots.get(botId);
    if (!bot || bot.userId !== userId) return null;
    bot.status = status;
    return { ...bot };
  }

  async closeAllBotsAndPositions(userId: string): Promise<number> {
    let paused = 0;
    for (const bot of this.bots.values()) {
      if (bot.userId === userId && bot.status !== 'paused') {
        bot.status = 'paused';
        paused++;
      }
    }
    const userBotIds = new Set(
      Array.from(this.bots.values())
        .filter((b) => b.userId === userId)
        .map((b) => b.id),
    );
    this.positions = this.positions.filter((p) => !userBotIds.has(p.botId));
    return paused;
  }

  seedPosition(pos: PositionRecord) {
    this.positions.push(pos);
  }

  seedFill(fill: FillRecord) {
    this.fills.push(fill);
  }

  async listPositions(userId: string): Promise<PositionRecord[]> {
    const botIds = new Set(
      Array.from(this.bots.values())
        .filter((b) => b.userId === userId)
        .map((b) => b.id),
    );
    return this.positions.filter((p) => botIds.has(p.botId));
  }

  async listFills(userId: string): Promise<FillRecord[]> {
    const botIds = new Set(
      Array.from(this.bots.values())
        .filter((b) => b.userId === userId)
        .map((b) => b.id),
    );
    return this.fills.filter((f) => botIds.has(f.botId));
  }

  async listEquitySnapshots(userId: string): Promise<EquityPoint[]> {
    const accountIds = new Set(
      Array.from(this.accounts.values())
        .filter((a) => a.userId === userId)
        .map((a) => a.id),
    );
    return this.equity.filter((e) => accountIds.has(e.accountId));
  }

  async listJournalNotes(userId: string): Promise<JournalNoteRecord[]> {
    return this.notes.filter((n) => n.userId === userId);
  }

  async createJournalNote(input: {
    userId: string;
    positionId: string;
    note: string;
    tags: string[];
  }): Promise<JournalNoteRecord> {
    const record: JournalNoteRecord = {
      id: randomUUID(),
      userId: input.userId,
      positionId: input.positionId,
      note: input.note,
      tags: input.tags,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.notes.push(record);
    return { ...record };
  }

  async getTelegramLink(userId: string): Promise<TelegramLinkRecord | null> {
    return this.telegramLinks.get(userId) ?? null;
  }

  async findUserByTelegramChat(chatId: string): Promise<UserRecord | null> {
    for (const link of this.telegramLinks.values()) {
      if (link.chatId === chatId) {
        return this.findUserById(link.userId);
      }
    }
    return null;
  }

  async linkTelegramChat(userId: string, chatId: string): Promise<void> {
    this.telegramLinks.set(userId, { userId, chatId, createdAt: new Date() });
  }

  async getTelegramSettings(userId: string): Promise<TelegramSettingsRecord> {
    return (
      this.telegramSettings.get(userId) ?? {
        userId,
        tradeOpened: true,
        tradeClosed: true,
        partialTaken: true,
        slMoved: true,
        dailySummary: true,
        drawdownWarning: true,
        killSwitch: true,
      }
    );
  }

  async upsertTelegramSettings(
    userId: string,
    settings: Omit<TelegramSettingsRecord, 'userId'>,
  ): Promise<TelegramSettingsRecord> {
    const record: TelegramSettingsRecord = { userId, ...settings };
    this.telegramSettings.set(userId, record);
    return { ...record };
  }

  async recordNotification(input: {
    userId: string;
    channel: string;
    message: string;
  }): Promise<void> {
    this.notifications.push(input);
  }

  async getPlatformKillSwitch(): Promise<boolean> {
    const latest = [...this.killSwitches]
      .reverse()
      .find((k) => k.scope === 'platform');
    return Boolean(latest?.enabled);
  }

  async recordAuditLog(input: {
    userId: string | null;
    action: string;
    details: Record<string, unknown>;
  }): Promise<AuditLogRecord> {
    const record: AuditLogRecord = {
      id: randomUUID(),
      userId: input.userId,
      action: input.action,
      details: input.details,
      createdAt: new Date(),
    };
    this.auditLogs.unshift(record);
    return record;
  }

  async listAuditLog(): Promise<AuditLogRecord[]> {
    return this.auditLogs.slice(0, 100);
  }
}
