import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramTransport {
  sendMessage(chatId: string, text: string, replyMarkup?: unknown): Promise<{ ok: boolean; blocked?: boolean }>;
}

export interface ApiBridge {
  linkAccount(chatId: string, code: string): Promise<{ ok: boolean; error?: string }>;
  runCommand(input: {
    chatId: string;
    command: 'status' | 'positions' | 'pnl' | 'pause' | 'resume' | 'strategies' | 'closeall';
    confirmed?: boolean;
    totpCode?: string;
  }): Promise<{ status: number; data: Record<string, unknown> }>;
}

export function signCallback(payload: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyCallback<T extends Record<string, unknown>>(
  token: string,
  secret: string,
): T | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export class TelegramBotHandler {
  private readonly rateHits = new Map<string, number[]>();
  private readonly blockedChats = new Set<string>();

  constructor(
    private readonly transport: TelegramTransport,
    private readonly api: ApiBridge,
    private readonly callbackSecret: string,
    private readonly maxPerMinute = 20,
  ) {}

  private checkRateLimit(chatId: string, nowMs = Date.now()): boolean {
    const windowStart = nowMs - 60_000;
    const hits = (this.rateHits.get(chatId) ?? []).filter((t) => t > windowStart);
    if (hits.length >= this.maxPerMinute) {
      this.rateHits.set(chatId, hits);
      return false;
    }
    hits.push(nowMs);
    this.rateHits.set(chatId, hits);
    return true;
  }

  async sendAlert(chatId: string, message: string): Promise<boolean> {
    if (this.blockedChats.has(chatId)) return false;
    const res = await this.transport.sendMessage(chatId, message);
    if (res.blocked) {
      this.blockedChats.add(chatId);
      return false;
    }
    return res.ok;
  }

  async handleMessage(chatId: string, text: string): Promise<void> {
    if (!this.checkRateLimit(chatId)) {
      await this.sendAlert(chatId, 'Rate limit exceeded. Please wait a minute.');
      return;
    }

    const trimmed = text.trim();
    if (/api[_-]?key|api[_-]?secret|secret[_-]?key/i.test(trimmed)) {
      await this.sendAlert(
        chatId,
        'Security notice: Never send exchange API keys in Telegram. Use the web Exchange Wizard.',
      );
      return;
    }

    const [cmd, ...args] = trimmed.split(/\s+/);

    if (cmd === '/help' || cmd === '/start') {
      await this.sendAlert(
        chatId,
        [
          'Plexi Bot commands:',
          '/link <code> — Link your Plexi account',
          '/status — Bot statuses',
          '/positions — Open positions',
          '/pnl — Equity & daily P&L',
          '/pause — Pause all bots',
          '/resume — Resume bots',
          '/strategies — Available strategies',
          '/closeall <2fa_code> — Confirm & close all (requires 2FA)',
        ].join('\n'),
      );
      return;
    }

    if (cmd === '/link') {
      const code = args[0];
      if (!code) {
        await this.sendAlert(chatId, 'Usage: /link <one-time-code>');
        return;
      }
      const res = await this.api.linkAccount(chatId, code);
      await this.sendAlert(
        chatId,
        res.ok ? 'Account linked successfully.' : `Link failed: ${res.error ?? 'invalid code'}`,
      );
      return;
    }

    if (cmd === '/closeall') {
      const totpCode = args[0];
      if (!totpCode) {
        const token = signCallback({ action: 'closeall_prompt', chatId, exp: Date.now() + 120_000 }, this.callbackSecret);
        await this.sendAlert(
          chatId,
          `Confirm closing all bots & positions by sending: /closeall <6-digit-2FA-code> (ref: ${token.slice(0, 12)})`,
        );
        return;
      }
      const res = await this.api.runCommand({
        chatId,
        command: 'closeall',
        confirmed: true,
        totpCode,
      });
      await this.sendAlert(
        chatId,
        res.status === 200
          ? `All bots paused (${String(res.data.pausedCount ?? 0)}) and kill switch recorded.`
          : `Close all rejected: ${String(res.data.error ?? 'error')}`,
      );
      return;
    }

    const mapped = {
      '/status': 'status',
      '/positions': 'positions',
      '/pnl': 'pnl',
      '/pause': 'pause',
      '/resume': 'resume',
      '/strategies': 'strategies',
    } as const;

    const command = mapped[cmd as keyof typeof mapped];
    if (!command) {
      await this.sendAlert(chatId, 'Unknown command. Send /help for options.');
      return;
    }

    const res = await this.api.runCommand({ chatId, command });
    if (res.status !== 200) {
      await this.sendAlert(chatId, `Command failed: ${String(res.data.error ?? 'error')}`);
      return;
    }
    await this.sendAlert(chatId, JSON.stringify(res.data));
  }

  async handleCallback(chatId: string, callbackData: string): Promise<void> {
    const verified = verifyCallback<{ action: string; chatId: string; exp: number }>(
      callbackData,
      this.callbackSecret,
    );
    if (!verified || verified.chatId !== chatId || verified.exp < Date.now()) {
      await this.sendAlert(chatId, 'Invalid or expired action.');
      return;
    }
    if (verified.action === 'pause') {
      await this.api.runCommand({ chatId, command: 'pause' });
      await this.sendAlert(chatId, 'Bots paused.');
    }
  }
}
