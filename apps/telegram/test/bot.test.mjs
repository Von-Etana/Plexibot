import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TelegramBotHandler,
  signCallback,
  verifyCallback,
} from '../src/bot.ts';

test('Telegram bot links account, rejects API keys, handles commands, and enforces 2FA on /closeall', async () => {
  const sent = [];
  const transport = {
    async sendMessage(chatId, text) {
      sent.push({ chatId, text });
      return { ok: true };
    },
  };
  const calls = [];
  const api = {
    async linkAccount(chatId, code) {
      calls.push({ type: 'link', chatId, code });
      return code === 'valid-code' ? { ok: true } : { ok: false, error: 'bad' };
    },
    async runCommand(input) {
      calls.push({ type: 'cmd', ...input });
      if (input.command === 'closeall' && input.totpCode !== '123456') {
        return { status: 401, data: { error: 'Valid 2FA code required' } };
      }
      return { status: 200, data: { ok: true, pausedCount: 1 } };
    },
  };

  const bot = new TelegramBotHandler(transport, api, 'secret-1', 10);

  // Reject API key in chat
  await bot.handleMessage('c1', 'here is my api_key: 12345');
  assert.match(sent.at(-1).text, /Never send exchange API keys/);

  // Link account
  await bot.handleMessage('c1', '/link valid-code');
  assert.match(sent.at(-1).text, /linked successfully/);

  // Pause & status
  await bot.handleMessage('c1', '/pause');
  assert.equal(calls.at(-1).command, 'pause');

  // /closeall requires 2FA
  await bot.handleMessage('c1', '/closeall');
  assert.match(sent.at(-1).text, /Confirm closing/);

  await bot.handleMessage('c1', '/closeall 000000');
  assert.match(sent.at(-1).text, /rejected/);

  await bot.handleMessage('c1', '/closeall 123456');
  assert.match(sent.at(-1).text, /All bots paused/);
});

test('signed callbacks, rate limit, and blocked chat handling', async () => {
  const sent = [];
  const transport = {
    async sendMessage(chatId, text) {
      if (chatId === 'blocked') return { ok: false, blocked: true };
      sent.push({ chatId, text });
      return { ok: true };
    },
  };
  const api = {
    async linkAccount() {
      return { ok: true };
    },
    async runCommand() {
      return { status: 200, data: { ok: true } };
    },
  };

  const bot = new TelegramBotHandler(transport, api, 'secret-2', 2);

  // Signed callback validation
  const good = signCallback(
    { action: 'pause', chatId: 'c2', exp: Date.now() + 60_000 },
    'secret-2',
  );
  assert.ok(verifyCallback(good, 'secret-2'));
  assert.equal(verifyCallback(`${good}tampered`, 'secret-2'), null);

  await bot.handleCallback('c2', good);
  assert.equal(sent.at(-1).text, 'Bots paused.');

  // Blocked chat is remembered and does not throw
  assert.equal(await bot.sendAlert('blocked', 'hi'), false);
  assert.equal(await bot.sendAlert('blocked', 'hi again'), false);

  // Rate limiting (> 2 per min)
  await bot.handleMessage('c3', '/help');
  await bot.handleMessage('c3', '/help');
  await bot.handleMessage('c3', '/help');
  assert.match(sent.at(-1).text, /Rate limit exceeded/);
});
