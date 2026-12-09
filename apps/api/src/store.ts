import type { Envelope } from '@plexi/core';

export type UserRole = 'user' | 'admin';
export type RiskProfile = 'conservative' | 'balanced' | 'aggressive';

export interface UserRecord {
  id: string;
  email: string;
  role: UserRole;
  passwordHash: string | null;
  emailVerifiedAt: Date | null;
  googleSub: string | null;
  totpSecret: string | null;
  totpEnabled: boolean;
  riskProfile: RiskProfile | null;
  paperCompletedAt: Date | null;
  disclosedAt: Date | null;
  disclosureVersion: string | null;
  createdAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  rotatedFrom: string | null;
  createdAt: Date;
}

export interface ExchangeAccountRecord {
  id: string;
  userId: string;
  venue: string;
  mode: 'paper' | 'sandbox';
  label: string;
  createdAt: Date;
}

export interface RiskSettingsRecord {
  userId: string;
  dailyLossPercent: number;
  riskPercent: number;
  maxOpenTrades: number;
  updatedAt: Date;
}

export interface BotRecord {
  id: string;
  userId: string;
  accountId: string;
  strategyId: string;
  strategySlug: string;
  strategyName: string;
  mode: 'paper' | 'sandbox';
  venue: string;
  timeframe: string;
  params: Record<string, unknown>;
  status: 'running' | 'paused';
  createdAt: Date;
}

export interface PositionRecord {
  id: string;
  botId: string;
  strategyId: string;
  symbol: string;
  side: 'long' | 'short';
  quantity: number;
  entryPrice: number;
  initialR: number;
  stopPrice: number;
  partialClosed: boolean;
  createdAt: Date;
}

export interface FillRecord {
  id: string;
  orderId: string;
  botId: string;
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  createdAt: Date;
}

export interface EquityPoint {
  accountId: string;
  equity: number;
  currency: string;
  createdAt: Date;
}

export interface JournalNoteRecord {
  id: string;
  userId: string;
  positionId: string;
  note: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface TelegramSettingsRecord {
  userId: string;
  tradeOpened: boolean;
  tradeClosed: boolean;
  partialTaken: boolean;
  slMoved: boolean;
  dailySummary: boolean;
  drawdownWarning: boolean;
  killSwitch: boolean;
}

export interface TelegramLinkRecord {
  userId: string;
  chatId: string;
  createdAt: Date;
}

export interface StrategyRecord {
  id: string;
  slug: string;
  name: string;
}

export interface AuditLogRecord {
  id: string;
  userId: string | null;
  action: string;
  details: Record<string, unknown>;
  createdAt: Date;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  plan: string;
  provider: string;
  externalId: string;
  status: string;
  currency: string;
  interval: 'monthly';
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  graceUntil: Date | null;
  cancelAtPeriodEnd: boolean;
  retryCount: number;
  createdAt: Date;
}

export interface InvoiceRecord {
  id: string;
  subscriptionId: string;
  amount: number;
  currency: string;
  externalId: string;
  createdAt: Date;
}

export interface CommissionLedgerRecord {
  id: string;
  userId: string;
  invoiceId: string | null;
  previousHigh: number;
  endingEquity: number;
  fee: number;
  periodEnd: string;
  prevHash: string;
  entryHash: string;
  calculationInputs: Record<string, unknown>;
  adjustmentAmount: number;
  adjustmentReason: string | null;
  adjustedBy: string | null;
  approvedBy: string | null;
  createdAt: Date;
}

export interface RebateRecord {
  id: string;
  userId: string;
  venue: string;
  attributionId: string;
  estimatedRebateUsd: number;
  createdAt: Date;
}

export interface ReconciliationRecord {
  id: string;
  accountId: string;
  botId: string | null;
  expectedBalance: number;
  actualBalance: number;
  status: 'ok' | 'mismatch';
  details: Record<string, unknown>;
  createdAt: Date;
}

export interface ApiStore {
  // Users
  createUser(input: {
    email: string;
    passwordHash?: string | null;
    googleSub?: string | null;
    role?: UserRole;
    emailVerifiedAt?: Date | null;
  }): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  findUserByGoogleSub(sub: string): Promise<UserRecord | null>;
  linkGoogleSub(userId: string, sub: string): Promise<void>;
  verifyEmail(userId: string): Promise<void>;
  updatePassword(userId: string, passwordHash: string): Promise<void>;
  setTotpSecret(userId: string, secret: string): Promise<void>;
  enableTotp(userId: string): Promise<void>;
  disableTotp(userId: string): Promise<void>;
  setRiskProfile(userId: string, profile: RiskProfile): Promise<void>;
  setDisclosure(userId: string, version: string): Promise<void>;
  markPaperCompleted(userId: string): Promise<void>;
  listUsers(): Promise<UserRecord[]>;

  // Sessions
  createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    rotatedFrom?: string | null;
  }): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  revokeSession(sessionId: string): Promise<void>;
  revokeAllUserSessions(userId: string): Promise<void>;

  // Auth tokens & recovery codes
  createAuthToken(input: {
    userId: string;
    kind: 'email_verify' | 'password_reset' | 'telegram_link';
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  consumeAuthToken(
    kind: 'email_verify' | 'password_reset' | 'telegram_link',
    tokenHash: string,
  ): Promise<string | null>;
  replaceRecoveryCodes(userId: string, codeHashes: string[]): Promise<void>;
  consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean>;

  // Risk settings & kill switch
  getRiskSettings(userId: string): Promise<RiskSettingsRecord>;
  upsertRiskSettings(
    userId: string,
    settings: Omit<RiskSettingsRecord, 'userId' | 'updatedAt'>,
  ): Promise<RiskSettingsRecord>;
  recordKillSwitch(input: {
    userId: string;
    scope: 'user' | 'bot' | 'strategy' | 'platform';
    enabled: boolean;
    reason: string;
    botId?: string;
  }): Promise<void>;

  // Exchange accounts
  listExchangeAccounts(userId: string): Promise<ExchangeAccountRecord[]>;
  createExchangeAccount(input: {
    id?: string;
    userId: string;
    venue: string;
    mode: 'paper' | 'sandbox';
    label: string;
    envelope?: Envelope;
  }): Promise<ExchangeAccountRecord>;

  // Strategies & Bots
  listStrategies(): Promise<StrategyRecord[]>;
  listBots(userId: string): Promise<BotRecord[]>;
  createBot(input: {
    userId: string;
    accountId: string;
    strategySlug: string;
    timeframe: string;
    params: Record<string, unknown>;
  }): Promise<BotRecord>;
  updateBotStatus(
    userId: string,
    botId: string,
    status: 'running' | 'paused',
  ): Promise<BotRecord | null>;
  closeAllBotsAndPositions(userId: string): Promise<number>;

  // Dashboard, positions, fills, equity
  listPositions(userId: string): Promise<PositionRecord[]>;
  listFills(userId: string): Promise<FillRecord[]>;
  listEquitySnapshots(userId: string): Promise<EquityPoint[]>;

  // Trade journal
  listJournalNotes(userId: string): Promise<JournalNoteRecord[]>;
  createJournalNote(input: {
    userId: string;
    positionId: string;
    note: string;
    tags: string[];
  }): Promise<JournalNoteRecord>;

  // Telegram
  getTelegramLink(userId: string): Promise<TelegramLinkRecord | null>;
  findUserByTelegramChat(chatId: string): Promise<UserRecord | null>;
  linkTelegramChat(userId: string, chatId: string): Promise<void>;
  getTelegramSettings(userId: string): Promise<TelegramSettingsRecord>;
  upsertTelegramSettings(
    userId: string,
    settings: Omit<TelegramSettingsRecord, 'userId'>,
  ): Promise<TelegramSettingsRecord>;
  recordNotification(input: {
    userId: string;
    channel: string;
    message: string;
  }): Promise<void>;

  // Admin & Audit
  getPlatformKillSwitch(): Promise<boolean>;
  recordAuditLog(input: {
    userId: string | null;
    action: string;
    details: Record<string, unknown>;
  }): Promise<AuditLogRecord>;
  listAuditLog(): Promise<AuditLogRecord[]>;

  // Phase 3: Billing, HWM Commission, Rebates, Reconciliation, Compliance
  getActiveSubscription(userId: string): Promise<SubscriptionRecord | null>;
  upsertSubscription(input: {
    userId: string;
    plan: string;
    provider: string;
    externalId: string;
    status: string;
    currency: string;
    graceUntil?: Date | null;
    cancelAtPeriodEnd?: boolean;
    retryCount?: number;
  }): Promise<SubscriptionRecord>;
  recordWebhookEvent(
    provider: string,
    eventId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<boolean>;
  listInvoices(userId: string): Promise<InvoiceRecord[]>;
  createInvoice(input: {
    subscriptionId: string;
    amount: number;
    currency: string;
    externalId: string;
  }): Promise<InvoiceRecord>;
  getDailyBacktestCount(userId: string): Promise<number>;
  incrementDailyBacktestCount(userId: string): Promise<void>;
  recordEquityFlow(input: {
    userId: string;
    accountId: string;
    kind: 'deposit' | 'withdrawal';
    amount: number;
    currency: string;
  }): Promise<void>;
  getCumulativeNetFlows(userId: string): Promise<number>;
  listCommissionLedger(userId?: string): Promise<CommissionLedgerRecord[]>;
  appendCommissionEntry(input: {
    userId: string;
    invoiceId?: string | null;
    previousHigh: number;
    endingEquity: number;
    fee: number;
    periodEnd: string;
    prevHash: string;
    entryHash: string;
    calculationInputs: Record<string, unknown>;
  }): Promise<CommissionLedgerRecord>;
  requestLedgerAdjustment(input: {
    ledgerId: string;
    amount: number;
    reason: string;
    adjustedBy: string;
  }): Promise<CommissionLedgerRecord | null>;
  approveLedgerAdjustment(input: {
    ledgerId: string;
    approvedBy: string;
  }): Promise<CommissionLedgerRecord | null>;
  listRebateAttributions(): Promise<RebateRecord[]>;
  recordRebateAttribution(input: {
    userId: string;
    venue: string;
    attributionId: string;
    estimatedRebateUsd: number;
  }): Promise<RebateRecord>;
  listReconciliationEvents(): Promise<ReconciliationRecord[]>;
  recordReconciliationEvent(input: {
    accountId: string;
    botId?: string | null;
    expectedBalance: number;
    actualBalance: number;
    status: 'ok' | 'mismatch';
    details: Record<string, unknown>;
  }): Promise<ReconciliationRecord>;
  recordDataRequest(userId: string, kind: 'export' | 'delete'): Promise<void>;
}
