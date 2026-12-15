import { randomUUID } from 'node:crypto';
import { getPlan } from './billing/plans.js';
import type { Envelope } from '@plexi/core';
import type {
  ApiStore,
  AuditLogRecord,
  BotRecord,
  CommissionLedgerRecord,
  EquityPoint,
  ExchangeAccountRecord,
  FillRecord,
  InvoiceRecord,
  JournalNoteRecord,
  PositionRecord,
  RebateRecord,
  ReconciliationRecord,
  RiskProfile,
  RiskSettingsRecord,
  SessionRecord,
  StrategyRecord,
  SubscriptionRecord,
  TelegramLinkRecord,
  TelegramSettingsRecord,
  UserRecord,
  UserRole,
  CopyTradeRecord,
  WalletRecommendationRecord,
  FeePolicyRecord,
  SolanaTransactionRecord,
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
    { id: '00000000-0000-4000-8000-000000000015', slug: 'copy_trade', name: 'Solana Copy Trade' },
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
  private subscriptions = new Map<string, SubscriptionRecord>();
  private webhookEvents = new Set<string>();
  private invoices: InvoiceRecord[] = [];
  private backtestCounts = new Map<string, number>();
  private equityFlows: Array<{ userId: string; kind: 'deposit' | 'withdrawal'; amount: number }> = [];
  private commissionLedger: CommissionLedgerRecord[] = [];
  private rebates: RebateRecord[] = [];
  private reconciliations: ReconciliationRecord[] = [];
  private solanaTransactions: SolanaTransactionRecord[] = [];
  private copyTrades: CopyTradeRecord[] = [];
  private walletRecommendations: WalletRecommendationRecord[] = [];
  private feePolicies: FeePolicyRecord[] = [];
  public dataRequests: Array<{ userId: string; kind: 'export' | 'delete'; createdAt: Date }> = [];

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
  async getExchangeCredentialEnvelope(userId: string, accountId: string): Promise<Envelope | null> {
    const account = this.accounts.get(accountId);
    return account?.userId === userId ? this.credentials.get(accountId) ?? null : null;
  }

  async listSolanaTransactions(userId: string): Promise<SolanaTransactionRecord[]> {
    return this.solanaTransactions.filter((x) => x.userId === userId).map((x) => ({ ...x }));
  }
  async createSolanaTransaction(input: Omit<SolanaTransactionRecord, 'id' | 'createdAt'>): Promise<SolanaTransactionRecord> {
    const existing = this.solanaTransactions.find((x) => x.userId === input.userId && x.idempotencyKey === input.idempotencyKey);
    if (existing) return { ...existing };
    const row = { ...input, id: randomUUID(), createdAt: new Date() };
    this.solanaTransactions.push(row);
    return { ...row };
  }
  async listCopyTrades(userId: string): Promise<CopyTradeRecord[]> {
    return this.copyTrades.filter((x) => x.userId === userId).map((x) => ({ ...x, allowedMints: [...x.allowedMints], blockedMints: [...x.blockedMints] }));
  }
  async createCopyTrade(input: Omit<CopyTradeRecord, 'id' | 'createdAt'>): Promise<CopyTradeRecord> {
    const row = { ...input, id: randomUUID(), createdAt: new Date(), allowedMints: [...input.allowedMints], blockedMints: [...input.blockedMints] };
    this.copyTrades.push(row);
    return { ...row };
  }
  async updateCopyTrade(userId: string, id: string, patch: Partial<Pick<CopyTradeRecord, 'status' | 'sizingMode' | 'sizingValue' | 'maxPerTrade' | 'maxDaily' | 'maxSlippageBps' | 'allowedMints' | 'blockedMints'>>): Promise<CopyTradeRecord | null> {
    const row = this.copyTrades.find((x) => x.userId === userId && x.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    return { ...row, allowedMints: [...row.allowedMints], blockedMints: [...row.blockedMints] };
  }
  async getLatestWalletRecommendations(network: string): Promise<WalletRecommendationRecord | null> {
    return this.walletRecommendations.filter((x) => x.network === network).sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())[0] ?? null;
  }
  async saveWalletRecommendations(input: Omit<WalletRecommendationRecord, 'id'>): Promise<WalletRecommendationRecord> {
    const row = { ...input, id: randomUUID() };
    this.walletRecommendations.push(row);
    return row;
  }
  async listFeePolicies(product?: FeePolicyRecord['product']): Promise<FeePolicyRecord[]> { return this.feePolicies.filter((x) => !product || x.product === product).sort((a,b) => b.createdAt.getTime()-a.createdAt.getTime()).map((x)=>({...x})); }
  async createFeePolicy(input: Omit<FeePolicyRecord, 'id'|'createdAt'|'approvedBy'|'status'|'version'>): Promise<FeePolicyRecord> { const version = this.feePolicies.filter((x)=>x.product===input.product).length+1; const row={...input,id:randomUUID(),version,status:'pending' as const,approvedBy:null,createdAt:new Date()}; this.feePolicies.push(row); return {...row}; }
  async approveFeePolicy(id:string,adminId:string):Promise<FeePolicyRecord|null>{const row=this.feePolicies.find(x=>x.id===id);if(!row||row.status!=='pending')return null;if(row.createdBy===adminId)throw new Error('Dual approval requires a different admin');for(const x of this.feePolicies)if(x.product===row.product&&x.status==='active')x.status='retired';row.status='active';row.approvedBy=adminId;return {...row};}
  async retireFeePolicy(id:string,_adminId:string):Promise<FeePolicyRecord|null>{void _adminId;const row=this.feePolicies.find(x=>x.id===id);if(!row)return null;row.status='retired';return {...row};}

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

  async getActiveSubscription(userId: string): Promise<SubscriptionRecord | null> {
    return [...this.subscriptions.values()].filter((s) => s.userId === userId)
      .sort((a, b) => {
        const rank = (s: SubscriptionRecord) => (['active', 'trialing', 'past_due'].includes(s.status) || (s.status === 'canceled' && s.cancelAtPeriodEnd)) && s.currentPeriodEnd > new Date() ? 1 : 0;
        return rank(b) - rank(a) || b.createdAt.getTime() - a.createdAt.getTime();
      })[0] ?? null;
  }
  async getPendingSubscription(userId: string): Promise<SubscriptionRecord | null> {
    return [...this.subscriptions.values()].filter((s) => s.userId === userId && s.status === 'pending')
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
  }

  async upsertSubscription(input: {
    userId: string;
    plan: string;
    provider: string;
    externalId: string;
    status: string;
    currency: string;
    graceUntil?: Date | null;
    cancelAtPeriodEnd?: boolean;
    retryCount?: number;
  }): Promise<SubscriptionRecord> {
    const existing = this.subscriptions.get(`${input.provider}:${input.externalId}`);
    const now = new Date();
    const record: SubscriptionRecord = {
      id: existing?.id ?? randomUUID(),
      userId: input.userId,
      plan: input.plan,
      provider: input.provider,
      externalId: input.externalId,
      status: input.status,
      currency: input.currency,
      interval: 'monthly',
      currentPeriodStart: existing?.currentPeriodStart ?? now,
      currentPeriodEnd:
        existing?.currentPeriodEnd ?? new Date(now.getTime() + 30 * 86400_000),
      graceUntil: input.graceUntil ?? null,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
      retryCount: input.retryCount ?? 0,
      createdAt: existing?.createdAt ?? now,
    };
    this.subscriptions.set(`${input.provider}:${input.externalId}`, record);
    return { ...record };
  }

  async recordWebhookEvent(
    provider: string,
    eventId: string,
  ): Promise<boolean> {
    const key = `${provider}:${eventId}`;
    if (this.webhookEvents.has(key)) return false;
    this.webhookEvents.add(key);
    return true;
  }
  async applyBillingEvent(input: {
    provider: 'stripe' | 'paystack'; eventId: string; eventType: string;
    payload: Record<string, unknown>; checkoutId?: string; subscriptionId?: string;
    userId?: string; status: 'active' | 'past_due' | 'canceled' | 'noop';
    paidAmountMinor?: number; paidCurrency?: string;
    periodEnd?: Date;
  }): Promise<'applied' | 'duplicate' | 'unmatched'> {
    const key = `${input.provider}:${input.eventId}`;
    if (this.webhookEvents.has(key)) return 'duplicate';
    const sub = [...this.subscriptions.values()].find((s) => s.provider === input.provider &&
      (s.externalId === input.checkoutId || s.externalId === input.subscriptionId));
    if (!sub || (input.userId && sub.userId !== input.userId)) return 'unmatched';
    if (sub.status === 'pending' && Date.now() - sub.createdAt.getTime() >= 24 * 3600_000) return 'unmatched';
    if (input.provider === 'paystack' && input.status === 'active' &&
      (input.paidCurrency !== sub.currency || input.paidAmountMinor !== Math.round(getPlan(sub.plan).monthlyPrice[sub.currency as 'USD' | 'EUR' | 'NGN'] * 100))) return 'unmatched';
    if (input.status !== 'noop') {
      this.subscriptions.delete(`${sub.provider}:${sub.externalId}`);
      this.subscriptions.set(`${sub.provider}:${input.subscriptionId ?? sub.externalId}`, { ...sub, externalId: input.subscriptionId ?? sub.externalId, status: input.status,
        cancelAtPeriodEnd: input.status === 'canceled' ? true : sub.cancelAtPeriodEnd,
        currentPeriodEnd: input.periodEnd ?? sub.currentPeriodEnd,
        graceUntil: input.status === 'past_due' ? new Date(Date.now() + 3 * 86400_000) : null });
    }
    this.webhookEvents.add(key);
    return 'applied';
  }

  async listInvoices(userId: string): Promise<InvoiceRecord[]> {
    const sub = await this.getActiveSubscription(userId);
    if (!sub) return [];
    return this.invoices.filter((i) => i.subscriptionId === sub.id);
  }

  async createInvoice(input: {
    subscriptionId: string;
    amount: number;
    currency: string;
    externalId: string;
  }): Promise<InvoiceRecord> {
    const inv: InvoiceRecord = {
      id: randomUUID(),
      subscriptionId: input.subscriptionId,
      amount: input.amount,
      currency: input.currency,
      externalId: input.externalId,
      createdAt: new Date(),
    };
    this.invoices.push(inv);
    return { ...inv };
  }

  async getDailyBacktestCount(userId: string): Promise<number> {
    const key = `${userId}:${new Date().toISOString().slice(0, 10)}`;
    return this.backtestCounts.get(key) ?? 0;
  }

  async incrementDailyBacktestCount(userId: string): Promise<void> {
    const key = `${userId}:${new Date().toISOString().slice(0, 10)}`;
    this.backtestCounts.set(key, (this.backtestCounts.get(key) ?? 0) + 1);
  }

  async recordEquityFlow(input: {
    userId: string;
    accountId: string;
    kind: 'deposit' | 'withdrawal';
    amount: number;
    currency: string;
  }): Promise<void> {
    this.equityFlows.push({
      userId: input.userId,
      kind: input.kind,
      amount: input.amount,
    });
  }

  async getCumulativeNetFlows(userId: string): Promise<number> {
    return this.equityFlows
      .filter((f) => f.userId === userId)
      .reduce((sum, f) => sum + (f.kind === 'deposit' ? f.amount : -f.amount), 0);
  }

  async listCommissionLedger(userId?: string): Promise<CommissionLedgerRecord[]> {
    return (
      userId
        ? this.commissionLedger.filter((c) => c.userId === userId)
        : this.commissionLedger
    ).map((c) => ({ ...c }));
  }

  async appendCommissionEntry(input: {
    userId: string;
    invoiceId?: string | null;
    previousHigh: number;
    endingEquity: number;
    fee: number;
    periodEnd: string;
    prevHash: string;
    entryHash: string;
    calculationInputs: Record<string, unknown>;
  }): Promise<CommissionLedgerRecord> {
    const entry: CommissionLedgerRecord = {
      id: randomUUID(),
      userId: input.userId,
      invoiceId: input.invoiceId ?? null,
      previousHigh: input.previousHigh,
      endingEquity: input.endingEquity,
      fee: input.fee,
      periodEnd: input.periodEnd,
      prevHash: input.prevHash,
      entryHash: input.entryHash,
      calculationInputs: input.calculationInputs,
      adjustmentAmount: 0,
      adjustmentReason: null,
      adjustedBy: null,
      approvedBy: null,
      createdAt: new Date(),
    };
    this.commissionLedger.push(entry);
    return { ...entry };
  }

  async requestLedgerAdjustment(input: {
    ledgerId: string;
    amount: number;
    reason: string;
    adjustedBy: string;
  }): Promise<CommissionLedgerRecord | null> {
    const entry = this.commissionLedger.find((c) => c.id === input.ledgerId);
    if (!entry) return null;
    entry.adjustmentAmount = input.amount;
    entry.adjustmentReason = input.reason;
    entry.adjustedBy = input.adjustedBy;
    entry.approvedBy = null;
    return { ...entry };
  }

  async approveLedgerAdjustment(input: {
    ledgerId: string;
    approvedBy: string;
  }): Promise<CommissionLedgerRecord | null> {
    const entry = this.commissionLedger.find((c) => c.id === input.ledgerId);
    if (!entry || !entry.adjustedBy) return null;
    if (entry.adjustedBy === input.approvedBy) {
      throw new Error('Dual approval requires a different admin user');
    }
    entry.approvedBy = input.approvedBy;
    entry.fee = Math.max(0, Number((entry.fee + entry.adjustmentAmount).toFixed(2)));
    return { ...entry };
  }

  async listRebateAttributions(): Promise<RebateRecord[]> {
    return this.rebates.map((r) => ({ ...r }));
  }

  async recordRebateAttribution(input: {
    userId: string;
    venue: string;
    attributionId: string;
    estimatedRebateUsd: number;
  }): Promise<RebateRecord> {
    const rec: RebateRecord = {
      id: randomUUID(),
      ...input,
      createdAt: new Date(),
    };
    this.rebates.push(rec);
    return { ...rec };
  }

  async listReconciliationEvents(): Promise<ReconciliationRecord[]> {
    return this.reconciliations.map((r) => ({ ...r }));
  }

  async recordReconciliationEvent(input: {
    accountId: string;
    botId?: string | null;
    expectedBalance: number;
    actualBalance: number;
    status: 'ok' | 'mismatch';
    details: Record<string, unknown>;
  }): Promise<ReconciliationRecord> {
    const rec: ReconciliationRecord = {
      id: randomUUID(),
      accountId: input.accountId,
      botId: input.botId ?? null,
      expectedBalance: input.expectedBalance,
      actualBalance: input.actualBalance,
      status: input.status,
      details: input.details,
      createdAt: new Date(),
    };
    this.reconciliations.unshift(rec);
    return { ...rec };
  }

  async recordDataRequest(userId: string, kind: 'export' | 'delete'): Promise<void> {
    this.dataRequests.push({ userId, kind, createdAt: new Date() });
  }
}
