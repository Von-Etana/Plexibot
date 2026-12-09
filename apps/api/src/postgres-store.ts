import type { Sql } from 'postgres';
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
} from './store.js';

function mapUser(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    role: row.role as UserRole,
    passwordHash: (row.password_hash as string | null) ?? null,
    emailVerifiedAt: row.email_verified_at ? new Date(String(row.email_verified_at)) : null,
    googleSub: (row.google_sub as string | null) ?? null,
    totpSecret: (row.totp_secret as string | null) ?? null,
    totpEnabled: Boolean(row.totp_enabled),
    riskProfile: (row.risk_profile as RiskProfile | null) ?? null,
    paperCompletedAt: row.paper_completed_at ? new Date(String(row.paper_completed_at)) : null,
    disclosedAt: row.disclosed_at ? new Date(String(row.disclosed_at)) : null,
    disclosureVersion: (row.disclosure_version as string | null) ?? null,
    createdAt: new Date(String(row.created_at)),
  };
}

export class PostgresApiStore implements ApiStore {
  constructor(private readonly db: Sql) {}

  async createUser(input: {
    email: string;
    passwordHash?: string | null;
    googleSub?: string | null;
    role?: UserRole;
    emailVerifiedAt?: Date | null;
  }): Promise<UserRecord> {
    return this.db.begin(async (tx) => {
      const sql = tx as unknown as Sql;
      const [row] = await sql`
        INSERT INTO users (email, password_hash, google_sub, role, email_verified_at)
        VALUES (${input.email.toLowerCase()}, ${input.passwordHash ?? null}, ${input.googleSub ?? null}, ${input.role ?? 'user'}, ${input.emailVerifiedAt ?? null})
        RETURNING *
      `;
      const user = mapUser(row);
      const [account] = await sql`
        INSERT INTO exchange_accounts (user_id, venue, mode, label)
        VALUES (${user.id}, 'simulated', 'paper', 'Default Paper Account')
        RETURNING id
      `;
      await sql`
        INSERT INTO equity_snapshots (account_id, equity, currency)
        VALUES (${String(account.id)}, 10000, 'USD')
      `;
      return user;
    });
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await this.db`SELECT * FROM users WHERE email = ${email.toLowerCase()}`;
    return row ? mapUser(row) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const [row] = await this.db`SELECT * FROM users WHERE id = ${id}`;
    return row ? mapUser(row) : null;
  }

  async findUserByGoogleSub(sub: string): Promise<UserRecord | null> {
    const [row] = await this.db`SELECT * FROM users WHERE google_sub = ${sub}`;
    return row ? mapUser(row) : null;
  }

  async linkGoogleSub(userId: string, sub: string): Promise<void> {
    await this.db`UPDATE users SET google_sub = ${sub} WHERE id = ${userId}`;
  }

  async verifyEmail(userId: string): Promise<void> {
    await this.db`UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = ${userId}`;
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.db`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId}`;
  }

  async setTotpSecret(userId: string, secret: string): Promise<void> {
    await this.db`UPDATE users SET totp_secret = ${secret} WHERE id = ${userId}`;
  }

  async enableTotp(userId: string): Promise<void> {
    await this.db`UPDATE users SET totp_enabled = true WHERE id = ${userId}`;
  }

  async disableTotp(userId: string): Promise<void> {
    await this.db`UPDATE users SET totp_enabled = false, totp_secret = null WHERE id = ${userId}`;
  }

  async setRiskProfile(userId: string, profile: RiskProfile): Promise<void> {
    await this.db`UPDATE users SET risk_profile = ${profile} WHERE id = ${userId}`;
  }

  async setDisclosure(userId: string, version: string): Promise<void> {
    await this.db`UPDATE users SET disclosed_at = now(), disclosure_version = ${version} WHERE id = ${userId}`;
  }

  async markPaperCompleted(userId: string): Promise<void> {
    await this.db`UPDATE users SET paper_completed_at = COALESCE(paper_completed_at, now()) WHERE id = ${userId}`;
  }

  async listUsers(): Promise<UserRecord[]> {
    const rows = await this.db`SELECT * FROM users ORDER BY created_at DESC`;
    return rows.map((r) => mapUser(r));
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    rotatedFrom?: string | null;
  }): Promise<SessionRecord> {
    const [row] = await this.db`
      INSERT INTO sessions (user_id, token_hash, expires_at, rotated_from)
      VALUES (${input.userId}, ${input.tokenHash}, ${input.expiresAt}, ${input.rotatedFrom ?? null})
      RETURNING *
    `;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      expiresAt: new Date(String(row.expires_at)),
      revokedAt: row.revoked_at ? new Date(String(row.revoked_at)) : null,
      rotatedFrom: (row.rotated_from as string | null) ?? null,
      createdAt: new Date(String(row.created_at)),
    };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const [row] = await this.db`SELECT * FROM sessions WHERE token_hash = ${tokenHash}`;
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      expiresAt: new Date(String(row.expires_at)),
      revokedAt: row.revoked_at ? new Date(String(row.revoked_at)) : null,
      rotatedFrom: (row.rotated_from as string | null) ?? null,
      createdAt: new Date(String(row.created_at)),
    };
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.db`UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = ${sessionId}`;
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.db`UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = ${userId}`;
  }

  async createAuthToken(input: {
    userId: string;
    kind: 'email_verify' | 'password_reset' | 'telegram_link';
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.db`
      INSERT INTO auth_tokens (user_id, kind, token_hash, expires_at)
      VALUES (${input.userId}, ${input.kind}, ${input.tokenHash}, ${input.expiresAt})
    `;
  }

  async consumeAuthToken(
    kind: 'email_verify' | 'password_reset' | 'telegram_link',
    tokenHash: string,
  ): Promise<string | null> {
    const [row] = await this.db`
      UPDATE auth_tokens
      SET used_at = now()
      WHERE kind = ${kind} AND token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > now()
      RETURNING user_id
    `;
    return row ? String(row.user_id) : null;
  }

  async replaceRecoveryCodes(userId: string, codeHashes: string[]): Promise<void> {
    await this.db.begin(async (tx) => {
      const sql = tx as unknown as Sql;
      await sql`DELETE FROM totp_recovery_codes WHERE user_id = ${userId}`;
      for (const codeHash of codeHashes) {
        await sql`INSERT INTO totp_recovery_codes (user_id, code_hash) VALUES (${userId}, ${codeHash})`;
      }
    });
  }

  async consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
    const [row] = await this.db`
      UPDATE totp_recovery_codes
      SET used_at = now()
      WHERE user_id = ${userId} AND code_hash = ${codeHash} AND used_at IS NULL
      RETURNING id
    `;
    return Boolean(row);
  }

  async getRiskSettings(userId: string): Promise<RiskSettingsRecord> {
    const [row] = await this.db`SELECT * FROM user_risk_settings WHERE user_id = ${userId}`;
    if (!row) {
      return {
        userId,
        dailyLossPercent: 3,
        riskPercent: 1,
        maxOpenTrades: 3,
        updatedAt: new Date(),
      };
    }
    return {
      userId: String(row.user_id),
      dailyLossPercent: Number(row.daily_loss_percent),
      riskPercent: Number(row.risk_percent),
      maxOpenTrades: Number(row.max_open_trades),
      updatedAt: new Date(String(row.updated_at)),
    };
  }

  async upsertRiskSettings(
    userId: string,
    settings: Omit<RiskSettingsRecord, 'userId' | 'updatedAt'>,
  ): Promise<RiskSettingsRecord> {
    const [row] = await this.db`
      INSERT INTO user_risk_settings (user_id, daily_loss_percent, risk_percent, max_open_trades, updated_at)
      VALUES (${userId}, ${settings.dailyLossPercent}, ${settings.riskPercent}, ${settings.maxOpenTrades}, now())
      ON CONFLICT (user_id) DO UPDATE SET
        daily_loss_percent = EXCLUDED.daily_loss_percent,
        risk_percent = EXCLUDED.risk_percent,
        max_open_trades = EXCLUDED.max_open_trades,
        updated_at = now()
      RETURNING *
    `;
    return {
      userId: String(row.user_id),
      dailyLossPercent: Number(row.daily_loss_percent),
      riskPercent: Number(row.risk_percent),
      maxOpenTrades: Number(row.max_open_trades),
      updatedAt: new Date(String(row.updated_at)),
    };
  }

  async recordKillSwitch(input: {
    userId: string;
    scope: 'user' | 'bot' | 'strategy' | 'platform';
    enabled: boolean;
    reason: string;
    botId?: string;
  }): Promise<void> {
    await this.db.begin(async (tx) => {
      const sql = tx as unknown as Sql;
      await sql`
        INSERT INTO kill_switch_events (user_id, bot_id, scope, enabled, reason)
        VALUES (${input.userId}, ${input.botId ?? null}, ${input.scope}, ${input.enabled}, ${input.reason})
      `;
      if (input.enabled && input.scope === 'user') {
        await sql`UPDATE bots SET status = 'paused' WHERE user_id = ${input.userId}`;
      }
    });
  }

  async listExchangeAccounts(userId: string): Promise<ExchangeAccountRecord[]> {
    const rows = await this.db`
      SELECT id, user_id, venue, mode, label, created_at
      FROM exchange_accounts WHERE user_id = ${userId} ORDER BY created_at DESC
    `;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      venue: String(r.venue),
      mode: r.mode as 'paper' | 'sandbox',
      label: String(r.label),
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async createExchangeAccount(input: {
    id?: string;
    userId: string;
    venue: string;
    mode: 'paper' | 'sandbox';
    label: string;
    envelope?: Envelope;
  }): Promise<ExchangeAccountRecord> {
    return this.db.begin(async (tx) => {
      const sql = tx as unknown as Sql;
      const [row] = input.id
        ? await sql`
            INSERT INTO exchange_accounts (id, user_id, venue, mode, label)
            VALUES (${input.id}, ${input.userId}, ${input.venue}, ${input.mode}, ${input.label})
            RETURNING *
          `
        : await sql`
            INSERT INTO exchange_accounts (user_id, venue, mode, label)
            VALUES (${input.userId}, ${input.venue}, ${input.mode}, ${input.label})
            RETURNING *
          `;
      if (input.envelope) {
        await sql`
          INSERT INTO api_credentials (account_id, envelope, withdrawals_enabled)
          VALUES (${String(row.id)}, ${sql.json(input.envelope as never)}, false)
        `;
      }
      return {
        id: String(row.id),
        userId: String(row.user_id),
        venue: String(row.venue),
        mode: row.mode as 'paper' | 'sandbox',
        label: String(row.label),
        createdAt: new Date(String(row.created_at)),
      };
    });
  }

  async listStrategies(): Promise<StrategyRecord[]> {
    const rows = await this.db`SELECT id, slug, name FROM strategies ORDER BY name`;
    return rows.map((r) => ({
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name),
    }));
  }

  async listBots(userId: string): Promise<BotRecord[]> {
    const rows = await this.db`
      SELECT b.id, b.user_id, b.account_id, b.strategy_id, s.slug AS strategy_slug, s.name AS strategy_name,
             a.mode, a.venue, c.timeframe, c.params, b.status, b.created_at
      FROM bots b
      JOIN strategies s ON s.id = b.strategy_id
      JOIN exchange_accounts a ON a.id = b.account_id
      JOIN strategy_configs c ON c.id = b.config_id
      WHERE b.user_id = ${userId}
      ORDER BY b.created_at DESC
    `;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      accountId: String(r.account_id),
      strategyId: String(r.strategy_id),
      strategySlug: String(r.strategy_slug),
      strategyName: String(r.strategy_name),
      mode: r.mode as 'paper' | 'sandbox',
      venue: String(r.venue),
      timeframe: String(r.timeframe),
      params: (r.params as Record<string, unknown>) ?? {},
      status: r.status as 'running' | 'paused',
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async createBot(input: {
    userId: string;
    accountId: string;
    strategySlug: string;
    timeframe: string;
    params: Record<string, unknown>;
  }): Promise<BotRecord> {
    return this.db.begin(async (tx) => {
      const sql = tx as unknown as Sql;
      const [account] = await sql`
        SELECT id, venue, mode FROM exchange_accounts WHERE id = ${input.accountId} AND user_id = ${input.userId}
      `;
      if (!account) throw new Error('Exchange account not found');
      const [strategy] = await sql`SELECT id, slug, name FROM strategies WHERE slug = ${input.strategySlug}`;
      if (!strategy) throw new Error('Strategy not found');
      const [config] = await sql`
        INSERT INTO strategy_configs (strategy_id, user_id, params, timeframe)
        VALUES (${String(strategy.id)}, ${input.userId}, ${sql.json(input.params as never)}, ${input.timeframe})
        RETURNING id
      `;
      const [bot] = await sql`
        INSERT INTO bots (user_id, account_id, config_id, strategy_id, status)
        VALUES (${input.userId}, ${input.accountId}, ${String(config.id)}, ${String(strategy.id)}, 'paused')
        RETURNING id, status, created_at
      `;
      return {
        id: String(bot.id),
        userId: input.userId,
        accountId: input.accountId,
        strategyId: String(strategy.id),
        strategySlug: String(strategy.slug),
        strategyName: String(strategy.name),
        mode: account.mode as 'paper' | 'sandbox',
        venue: String(account.venue),
        timeframe: input.timeframe,
        params: input.params,
        status: bot.status as 'running' | 'paused',
        createdAt: new Date(String(bot.created_at)),
      };
    });
  }

  async updateBotStatus(
    userId: string,
    botId: string,
    status: 'running' | 'paused',
  ): Promise<BotRecord | null> {
    const [updated] = await this.db`
      UPDATE bots SET status = ${status} WHERE id = ${botId} AND user_id = ${userId} RETURNING id
    `;
    if (!updated) return null;
    const bots = await this.listBots(userId);
    return bots.find((b) => b.id === botId) ?? null;
  }

  async closeAllBotsAndPositions(userId: string): Promise<number> {
    const rows = await this.db`
      UPDATE bots SET status = 'paused' WHERE user_id = ${userId} AND status <> 'paused' RETURNING id
    `;
    return rows.length;
  }

  async listPositions(userId: string): Promise<PositionRecord[]> {
    const rows = await this.db`
      SELECT p.* FROM positions p
      JOIN bots b ON b.id = p.bot_id
      WHERE b.user_id = ${userId} AND p.quantity > 0
      ORDER BY p.created_at DESC
    `;
    return rows.map((r) => ({
      id: String(r.id),
      botId: String(r.bot_id),
      strategyId: String(r.strategy_id),
      symbol: String(r.symbol),
      side: r.side as 'long' | 'short',
      quantity: Number(r.quantity),
      entryPrice: Number(r.entry_price),
      initialR: Number(r.initial_r),
      stopPrice: Number(r.stop_price),
      partialClosed: Boolean(r.partial_closed),
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async listFills(userId: string): Promise<FillRecord[]> {
    const rows = await this.db`
      SELECT f.id, f.order_id, o.bot_id, o.symbol, o.side, f.quantity, f.price, f.created_at
      FROM fills f
      JOIN orders o ON o.id = f.order_id
      JOIN bots b ON b.id = o.bot_id
      WHERE b.user_id = ${userId}
      ORDER BY f.created_at DESC
      LIMIT 100
    `;
    return rows.map((r) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      botId: String(r.bot_id),
      symbol: String(r.symbol),
      side: r.side as 'buy' | 'sell',
      quantity: Number(r.quantity),
      price: Number(r.price),
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async listEquitySnapshots(userId: string): Promise<EquityPoint[]> {
    const rows = await this.db`
      SELECT e.account_id, e.equity, e.currency, e.created_at
      FROM equity_snapshots e
      JOIN exchange_accounts a ON a.id = e.account_id
      WHERE a.user_id = ${userId}
      ORDER BY e.created_at ASC
      LIMIT 200
    `;
    return rows.map((r) => ({
      accountId: String(r.account_id),
      equity: Number(r.equity),
      currency: String(r.currency),
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async listJournalNotes(userId: string): Promise<JournalNoteRecord[]> {
    const rows = await this.db`
      SELECT * FROM trade_journal_notes WHERE user_id = ${userId} ORDER BY created_at DESC
    `;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      positionId: String(r.position_id),
      note: String(r.note),
      tags: (r.tags as string[]) ?? [],
      createdAt: new Date(String(r.created_at)),
      updatedAt: new Date(String(r.updated_at)),
    }));
  }

  async createJournalNote(input: {
    userId: string;
    positionId: string;
    note: string;
    tags: string[];
  }): Promise<JournalNoteRecord> {
    const [row] = await this.db`
      INSERT INTO trade_journal_notes (user_id, position_id, note, tags)
      VALUES (${input.userId}, ${input.positionId}, ${input.note}, ${input.tags})
      RETURNING *
    `;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      positionId: String(row.position_id),
      note: String(row.note),
      tags: (row.tags as string[]) ?? [],
      createdAt: new Date(String(row.created_at)),
      updatedAt: new Date(String(row.updated_at)),
    };
  }

  async getTelegramLink(userId: string): Promise<TelegramLinkRecord | null> {
    const [row] = await this.db`SELECT * FROM telegram_links WHERE user_id = ${userId}`;
    return row
      ? {
          userId: String(row.user_id),
          chatId: String(row.chat_id),
          createdAt: new Date(String(row.created_at)),
        }
      : null;
  }

  async findUserByTelegramChat(chatId: string): Promise<UserRecord | null> {
    const [row] = await this.db`
      SELECT u.* FROM users u
      JOIN telegram_links t ON t.user_id = u.id
      WHERE t.chat_id = ${chatId}
    `;
    return row ? mapUser(row) : null;
  }

  async linkTelegramChat(userId: string, chatId: string): Promise<void> {
    await this.db`
      INSERT INTO telegram_links (user_id, chat_id)
      VALUES (${userId}, ${chatId})
      ON CONFLICT (user_id) DO UPDATE SET chat_id = EXCLUDED.chat_id
    `;
  }

  async getTelegramSettings(userId: string): Promise<TelegramSettingsRecord> {
    const [row] = await this.db`
      SELECT * FROM telegram_notification_settings WHERE user_id = ${userId}
    `;
    if (!row) {
      return {
        userId,
        tradeOpened: true,
        tradeClosed: true,
        partialTaken: true,
        slMoved: true,
        dailySummary: true,
        drawdownWarning: true,
        killSwitch: true,
      };
    }
    return {
      userId: String(row.user_id),
      tradeOpened: Boolean(row.trade_opened),
      tradeClosed: Boolean(row.trade_closed),
      partialTaken: Boolean(row.partial_taken),
      slMoved: Boolean(row.sl_moved),
      dailySummary: Boolean(row.daily_summary),
      drawdownWarning: Boolean(row.drawdown_warning),
      killSwitch: Boolean(row.kill_switch),
    };
  }

  async upsertTelegramSettings(
    userId: string,
    settings: Omit<TelegramSettingsRecord, 'userId'>,
  ): Promise<TelegramSettingsRecord> {
    await this.db`
      INSERT INTO telegram_notification_settings (
        user_id, trade_opened, trade_closed, partial_taken, sl_moved, daily_summary, drawdown_warning, kill_switch, updated_at
      )
      VALUES (
        ${userId}, ${settings.tradeOpened}, ${settings.tradeClosed}, ${settings.partialTaken},
        ${settings.slMoved}, ${settings.dailySummary}, ${settings.drawdownWarning}, ${settings.killSwitch}, now()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        trade_opened = EXCLUDED.trade_opened,
        trade_closed = EXCLUDED.trade_closed,
        partial_taken = EXCLUDED.partial_taken,
        sl_moved = EXCLUDED.sl_moved,
        daily_summary = EXCLUDED.daily_summary,
        drawdown_warning = EXCLUDED.drawdown_warning,
        kill_switch = EXCLUDED.kill_switch,
        updated_at = now()
    `;
    return { userId, ...settings };
  }

  async recordNotification(input: {
    userId: string;
    channel: string;
    message: string;
  }): Promise<void> {
    await this.db`
      INSERT INTO notifications (user_id, channel, message)
      VALUES (${input.userId}, ${input.channel}, ${input.message})
    `;
  }

  async getPlatformKillSwitch(): Promise<boolean> {
    const [row] = await this.db`
      SELECT enabled FROM kill_switch_events
      WHERE scope = 'platform'
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `;
    return Boolean(row?.enabled);
  }

  async recordAuditLog(input: {
    userId: string | null;
    action: string;
    details: Record<string, unknown>;
  }): Promise<AuditLogRecord> {
    const [row] = await this.db`
      INSERT INTO audit_log (user_id, action, details)
      VALUES (${input.userId}, ${input.action}, ${this.db.json(input.details as never)})
      RETURNING *
    `;
    return {
      id: String(row.id),
      userId: row.user_id ? String(row.user_id) : null,
      action: String(row.action),
      details: (row.details as Record<string, unknown>) ?? {},
      createdAt: new Date(String(row.created_at)),
    };
  }

  async listAuditLog(): Promise<AuditLogRecord[]> {
    const rows = await this.db`
      SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100
    `;
    return rows.map((row) => ({
      id: String(row.id),
      userId: row.user_id ? String(row.user_id) : null,
      action: String(row.action),
      details: (row.details as Record<string, unknown>) ?? {},
      createdAt: new Date(String(row.created_at)),
    }));
  }

  async getActiveSubscription(userId: string): Promise<SubscriptionRecord | null> {
    const [row] = await this.db`
      SELECT * FROM subscriptions WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 1
    `;
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      plan: String(row.plan),
      provider: String(row.provider),
      externalId: String(row.external_id),
      status: String(row.status),
      currency: String(row.currency ?? 'USD'),
      interval: 'monthly',
      currentPeriodStart: new Date(String(row.current_period_start ?? row.created_at)),
      currentPeriodEnd: new Date(String(row.current_period_end ?? row.created_at)),
      graceUntil: row.grace_until ? new Date(String(row.grace_until)) : null,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      retryCount: Number(row.retry_count ?? 0),
      createdAt: new Date(String(row.created_at)),
    };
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
    const [row] = await this.db`
      INSERT INTO subscriptions (user_id, plan, provider, external_id, status, currency, grace_until, cancel_at_period_end, retry_count)
      VALUES (${input.userId}, ${input.plan}, ${input.provider}, ${input.externalId}, ${input.status}, ${input.currency}, ${input.graceUntil ?? null}, ${input.cancelAtPeriodEnd ?? false}, ${input.retryCount ?? 0})
      ON CONFLICT (provider, external_id) DO UPDATE SET
        plan = EXCLUDED.plan,
        status = EXCLUDED.status,
        currency = EXCLUDED.currency,
        grace_until = EXCLUDED.grace_until,
        cancel_at_period_end = EXCLUDED.cancel_at_period_end,
        retry_count = EXCLUDED.retry_count
      RETURNING *
    `;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      plan: String(row.plan),
      provider: String(row.provider),
      externalId: String(row.external_id),
      status: String(row.status),
      currency: String(row.currency ?? 'USD'),
      interval: 'monthly',
      currentPeriodStart: new Date(String(row.current_period_start ?? row.created_at)),
      currentPeriodEnd: new Date(String(row.current_period_end ?? row.created_at)),
      graceUntil: row.grace_until ? new Date(String(row.grace_until)) : null,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      retryCount: Number(row.retry_count ?? 0),
      createdAt: new Date(String(row.created_at)),
    };
  }

  async recordWebhookEvent(
    provider: string,
    eventId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<boolean> {
    const rows = await this.db`
      INSERT INTO billing_webhook_events (provider, event_id, event_type, payload)
      VALUES (${provider}, ${eventId}, ${eventType}, ${this.db.json(payload as never)})
      ON CONFLICT (provider, event_id) DO NOTHING
      RETURNING id
    `;
    return rows.length > 0;
  }

  async listInvoices(userId: string): Promise<InvoiceRecord[]> {
    const rows = await this.db`
      SELECT i.* FROM invoices i
      JOIN subscriptions s ON s.id = i.subscription_id
      WHERE s.user_id = ${userId}
      ORDER BY i.created_at DESC
    `;
    return rows.map((r) => ({
      id: String(r.id),
      subscriptionId: String(r.subscription_id),
      amount: Number(r.amount),
      currency: String(r.currency),
      externalId: String(r.external_id),
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async createInvoice(input: {
    subscriptionId: string;
    amount: number;
    currency: string;
    externalId: string;
  }): Promise<InvoiceRecord> {
    const [row] = await this.db`
      INSERT INTO invoices (subscription_id, amount, currency, external_id)
      VALUES (${input.subscriptionId}, ${input.amount}, ${input.currency}, ${input.externalId})
      RETURNING *
    `;
    return {
      id: String(row.id),
      subscriptionId: String(row.subscription_id),
      amount: Number(row.amount),
      currency: String(row.currency),
      externalId: String(row.external_id),
      createdAt: new Date(String(row.created_at)),
    };
  }

  async getDailyBacktestCount(userId: string): Promise<number> {
    const [row] = await this.db`
      SELECT count(*)::int AS cnt FROM audit_log
      WHERE user_id = ${userId} AND action = 'BACKTEST_RUN' AND created_at >= date_trunc('day', now())
    `;
    return Number(row?.cnt ?? 0);
  }

  async incrementDailyBacktestCount(userId: string): Promise<void> {
    await this.recordAuditLog({ userId, action: 'BACKTEST_RUN', details: {} });
  }

  async recordEquityFlow(input: {
    userId: string;
    accountId: string;
    kind: 'deposit' | 'withdrawal';
    amount: number;
    currency: string;
  }): Promise<void> {
    await this.db`
      INSERT INTO equity_flows (user_id, account_id, kind, amount, currency)
      VALUES (${input.userId}, ${input.accountId}, ${input.kind}, ${input.amount}, ${input.currency})
    `;
  }

  async getCumulativeNetFlows(userId: string): Promise<number> {
    const [row] = await this.db`
      SELECT COALESCE(SUM(CASE WHEN kind = 'deposit' THEN amount ELSE -amount END), 0)::float8 AS net
      FROM equity_flows WHERE user_id = ${userId}
    `;
    return Number(row?.net ?? 0);
  }

  async listCommissionLedger(userId?: string): Promise<CommissionLedgerRecord[]> {
    const rows = userId
      ? await this.db`SELECT * FROM commission_ledger WHERE user_id = ${userId} ORDER BY created_at ASC`
      : await this.db`SELECT * FROM commission_ledger ORDER BY created_at DESC LIMIT 100`;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      invoiceId: r.invoice_id ? String(r.invoice_id) : null,
      previousHigh: Number(r.previous_high),
      endingEquity: Number(r.ending_equity),
      fee: Number(r.fee),
      periodEnd: String(r.period_end),
      prevHash: String(r.prev_hash ?? 'GENESIS'),
      entryHash: String(r.entry_hash ?? ''),
      calculationInputs: (r.calculation_inputs as Record<string, unknown>) ?? {},
      adjustmentAmount: Number(r.adjustment_amount ?? 0),
      adjustmentReason: (r.adjustment_reason as string | null) ?? null,
      adjustedBy: r.adjusted_by ? String(r.adjusted_by) : null,
      approvedBy: r.approved_by ? String(r.approved_by) : null,
      createdAt: new Date(String(r.created_at)),
    }));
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
    const [r] = await this.db`
      INSERT INTO commission_ledger (
        user_id, invoice_id, previous_high, ending_equity, fee, period_end, prev_hash, entry_hash, calculation_inputs
      )
      VALUES (
        ${input.userId}, ${input.invoiceId ?? null}, ${input.previousHigh}, ${input.endingEquity},
        ${input.fee}, ${input.periodEnd}, ${input.prevHash}, ${input.entryHash}, ${this.db.json(input.calculationInputs as never)}
      )
      RETURNING *
    `;
    return {
      id: String(r.id),
      userId: String(r.user_id),
      invoiceId: r.invoice_id ? String(r.invoice_id) : null,
      previousHigh: Number(r.previous_high),
      endingEquity: Number(r.ending_equity),
      fee: Number(r.fee),
      periodEnd: String(r.period_end),
      prevHash: String(r.prev_hash ?? 'GENESIS'),
      entryHash: String(r.entry_hash ?? ''),
      calculationInputs: (r.calculation_inputs as Record<string, unknown>) ?? {},
      adjustmentAmount: Number(r.adjustment_amount ?? 0),
      adjustmentReason: (r.adjustment_reason as string | null) ?? null,
      adjustedBy: r.adjusted_by ? String(r.adjusted_by) : null,
      approvedBy: r.approved_by ? String(r.approved_by) : null,
      createdAt: new Date(String(r.created_at)),
    };
  }

  async requestLedgerAdjustment(input: {
    ledgerId: string;
    amount: number;
    reason: string;
    adjustedBy: string;
  }): Promise<CommissionLedgerRecord | null> {
    const [r] = await this.db`
      UPDATE commission_ledger
      SET adjustment_amount = ${input.amount}, adjustment_reason = ${input.reason}, adjusted_by = ${input.adjustedBy}, approved_by = NULL
      WHERE id = ${input.ledgerId}
      RETURNING *
    `;
    if (!r) return null;
    const all = await this.listCommissionLedger();
    return all.find((x) => x.id === String(r.id)) ?? null;
  }

  async approveLedgerAdjustment(input: {
    ledgerId: string;
    approvedBy: string;
  }): Promise<CommissionLedgerRecord | null> {
    const [r] = await this.db`
      SELECT * FROM commission_ledger WHERE id = ${input.ledgerId}
    `;
    if (!r || !r.adjusted_by) return null;
    if (String(r.adjusted_by) === input.approvedBy) {
      throw new Error('Dual approval requires a different admin user');
    }
    const newFee = Math.max(0, Number(r.fee) + Number(r.adjustment_amount ?? 0));
    await this.db`
      UPDATE commission_ledger SET approved_by = ${input.approvedBy}, fee = ${newFee} WHERE id = ${input.ledgerId}
    `;
    const all = await this.listCommissionLedger();
    return all.find((x) => x.id === input.ledgerId) ?? null;
  }

  async listRebateAttributions(): Promise<RebateRecord[]> {
    const rows = await this.db`SELECT * FROM rebate_attributions ORDER BY created_at DESC LIMIT 100`;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      venue: String(r.venue),
      attributionId: String(r.attribution_id),
      estimatedRebateUsd: Number(r.estimated_rebate_usd),
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async recordRebateAttribution(input: {
    userId: string;
    venue: string;
    attributionId: string;
    estimatedRebateUsd: number;
  }): Promise<RebateRecord> {
    const [r] = await this.db`
      INSERT INTO rebate_attributions (user_id, venue, attribution_id, estimated_rebate_usd)
      VALUES (${input.userId}, ${input.venue}, ${input.attributionId}, ${input.estimatedRebateUsd})
      RETURNING *
    `;
    return {
      id: String(r.id),
      userId: String(r.user_id),
      venue: String(r.venue),
      attributionId: String(r.attribution_id),
      estimatedRebateUsd: Number(r.estimated_rebate_usd),
      createdAt: new Date(String(r.created_at)),
    };
  }

  async listReconciliationEvents(): Promise<ReconciliationRecord[]> {
    const rows = await this.db`SELECT * FROM reconciliation_events ORDER BY created_at DESC LIMIT 100`;
    return rows.map((r) => ({
      id: String(r.id),
      accountId: String(r.account_id),
      botId: r.bot_id ? String(r.bot_id) : null,
      expectedBalance: Number(r.expected_balance),
      actualBalance: Number(r.actual_balance),
      status: r.status as 'ok' | 'mismatch',
      details: (r.details as Record<string, unknown>) ?? {},
      createdAt: new Date(String(r.created_at)),
    }));
  }

  async recordReconciliationEvent(input: {
    accountId: string;
    botId?: string | null;
    expectedBalance: number;
    actualBalance: number;
    status: 'ok' | 'mismatch';
    details: Record<string, unknown>;
  }): Promise<ReconciliationRecord> {
    const [r] = await this.db`
      INSERT INTO reconciliation_events (account_id, bot_id, expected_balance, actual_balance, status, details)
      VALUES (${input.accountId}, ${input.botId ?? null}, ${input.expectedBalance}, ${input.actualBalance}, ${input.status}, ${this.db.json(input.details as never)})
      RETURNING *
    `;
    return {
      id: String(r.id),
      accountId: String(r.account_id),
      botId: r.bot_id ? String(r.bot_id) : null,
      expectedBalance: Number(r.expected_balance),
      actualBalance: Number(r.actual_balance),
      status: r.status as 'ok' | 'mismatch',
      details: (r.details as Record<string, unknown>) ?? {},
      createdAt: new Date(String(r.created_at)),
    };
  }

  async recordDataRequest(userId: string, kind: 'export' | 'delete'): Promise<void> {
    await this.db`INSERT INTO data_requests (user_id, kind) VALUES (${userId}, ${kind})`;
  }
}
