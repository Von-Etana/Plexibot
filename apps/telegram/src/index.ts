import { createServer, type IncomingMessage } from 'node:http';
import {
  TelegramBotHandler,
  type ApiBridge,
  type TelegramTransport,
} from './bot.js';

export { TelegramBotHandler, signCallback, verifyCallback } from './bot.js';

const botToken = process.env.TELEGRAM_BOT_TOKEN ?? '';
const apiUrl = process.env.API_URL ?? 'http://api:3001';
const bridgeSecret = process.env.TELEGRAM_BRIDGE_SECRET ?? '';
const callbackSecret = process.env.TELEGRAM_CALLBACK_SECRET ?? 'dev-callback-secret';

const transport: TelegramTransport = {
  async sendMessage(chatId, text, replyMarkup) {
    if (!botToken) return { ok: true };
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    if (res.status === 403) return { ok: false, blocked: true };
    return { ok: res.ok };
  },
};

const apiBridge: ApiBridge = {
  async linkAccount(chatId, code) {
    const res = await fetch(`${apiUrl}/telegram/link`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(bridgeSecret ? { 'x-telegram-secret': bridgeSecret } : {}),
      },
      body: JSON.stringify({ chatId, code }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return res.ok ? { ok: true } : { ok: false, error: data.error };
  },
  async runCommand(input) {
    const res = await fetch(`${apiUrl}/telegram/command`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(bridgeSecret ? { 'x-telegram-secret': bridgeSecret } : {}),
      },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  },
};

const handler = new TelegramBotHandler(transport, apiBridge, callbackSecret);

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

if (process.env.NODE_ENV !== 'test') {
  const server = createServer((req, res) => {
    void (async () => {
      if (req.method === 'GET' && req.url === '/health') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ service: 'telegram', status: 'up' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/webhook') {
        const body = await readJson(req);
        const msg = body.message as { chat?: { id?: number | string }; text?: string } | undefined;
        if (msg?.chat?.id && typeof msg.text === 'string') {
          await handler.handleMessage(String(msg.chat.id), msg.text);
        }
        const cb = body.callback_query as { message?: { chat?: { id?: number | string } }; data?: string } | undefined;
        if (cb?.message?.chat?.id && typeof cb.data === 'string') {
          await handler.handleCallback(String(cb.message.chat.id), cb.data);
        }
        res.writeHead(200).end('ok');
        return;
      }
      if (req.method === 'POST' && req.url === '/notify') {
        const body = await readJson(req);
        if (typeof body.chatId === 'string' && typeof body.message === 'string') {
          await handler.sendAlert(body.chatId, body.message);
        }
        res.writeHead(200).end('ok');
        return;
      }
      res.writeHead(404).end();
    })().catch(() => {
      res.writeHead(500).end();
    });
  });
  server.listen(8080, '0.0.0.0');
  process.once('SIGTERM', () => server.close());
}
