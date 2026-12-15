import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildConfig } from '../src/config/index.ts';
import { MartingaleManager } from '../src/engine/martingale.ts';
import { StakeEngine } from '../src/engine/stake-engine.ts';
import { GmgnMcpClient, USDC_MINT } from '../src/agent/gmgn-mcp.ts';
import { HermesAgent } from '../src/agent/hermes-agent.ts';
import { MARTINGALE_SYSTEM_PROMPT } from '../src/agent/prompts/martingale-prompt.ts';

function makeMemoryRedis() {
  const kv = new Map();
  const sets = new Map();
  return {
    async get(k) { return kv.get(k) ?? null; },
    async set(k, v, _mode, _seconds, condition) { if (condition === 'NX' && kv.has(k)) return null; kv.set(k, v); return 'OK'; },
    async eval(_script, _count, k, owner) { if (kv.get(k) !== owner) return 0; kv.delete(k); return 1; },
    async del(k) { return kv.delete(k) ? 1 : 0; },
    async smembers(k) { return Array.from(sets.get(k) ?? []); },
    async sadd(k, ...m) {
      const s = sets.get(k) ?? new Set();
      m.forEach((x) => s.add(x));
      sets.set(k, s);
      return m.length;
    },
    async srem(k, ...m) {
      const s = sets.get(k) ?? new Set();
      let c = 0;
      m.forEach((x) => { if (s.delete(x)) c++; });
      return c;
    },
    async scard(k) { return (sets.get(k) ?? new Set()).size; },
    async quit() { return 'OK'; },
  };
}

test('concurrent signals use one atomic reservation', async () => {
  const redis = makeMemoryRedis();
  const cfg = buildConfig('MGALE', { HERMES_MODEL: 'test-model' });
  let release;
  let entered;
  const enteredPromise = new Promise((resolve) => { entered = resolve; });
  const waiting = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const agent = new HermesAgent({
    botMode: 'MARTINGALE', systemPrompt: 'test', config: cfg, redis,
    gmgnClient: {}, telegramSendFn: async () => {}, redisNamespace: 'race:', walletPrivateKey: 'test',
    chatClient: { chat: { completions: { async create() { calls++; entered(); await waiting; return { choices: [{ message: { content: 'Done' } }] }; } } } },
  });
  const first = agent.processSignal('first', '@test');
  await enteredPromise;
  await agent.processSignal('second', '@test');
  assert.equal(calls, 1);
  release();
  await first;
});

test('HermesAgent runs full BUY loop, enforces honeypot & 1-position guard, and exits on TP', async () => {
  const redis = makeMemoryRedis();
  const cfg = buildConfig('MGALE', {
    MGALE_TELEGRAM_OWNER_CHAT_ID: 'owner-1',
    HERMES_MODEL: 'NousResearch/Hermes-4-70B',
  });
  const mgr = new MartingaleManager(redis, 'mgale:');
  const stakeEngine = new StakeEngine(mgr, cfg);
  stakeEngine.initDaySnapshot(1000);

  let currentPrice = 1.0;
  const mockGmgnFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const tool = body.params.name;
    let payload = {};
    if (tool === 'get_token_info') {
      payload = {
        symbol: 'BONK',
        name: 'Bonk',
        mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
        market_cap: 5000000,
        liquidity_usd: 250000,
        is_honeypot: false,
        price_usd: 1.0,
        volume_24h: 900000,
      };
    } else if (tool === 'swap') {
      payload = {
        tx_signature: '5xMockTxSignature1234567890',
        input_amount: body.params.arguments.amount,
        output_amount: 100,
        price_impact_pct: 0.2,
      };
    } else if (tool === 'get_token_price') {
      payload = {
        price_usd: currentPrice,
        change_24h_pct: 35,
        volume_24h: 900000,
        source: 'gmgn',
        timestamp: new Date().toISOString(),
      };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return { result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } };
      },
    };
  };

  const gmgn = new GmgnMcpClient('https://gmgn.ai/mcp', 'test-key', 'https://api.mainnet-beta.solana.com', mockGmgnFetch);
  const notifications = [];

  const responses = [
    `<tool_call>{"name":"parse_signal","arguments":{"raw_message":"Buy $BONK CA: DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263","source_channel":"@alpha"}}</tool_call>`,
    `<tool_call>{"name":"get_wallet_balance","arguments":{}}</tool_call>`,
    `<tool_call>{"name":"calculate_stake","arguments":{"wallet_total_usd":1000}}</tool_call>`,
    `<tool_call>{"name":"gmgn_get_token_info","arguments":{"token_mint":"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"}}</tool_call>`,
    `<tool_call>{"name":"gmgn_execute_swap","arguments":{"input_mint":"${USDC_MINT}","output_mint":"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263","amount_usd":100,"slippage_bps":150}}</tool_call>`,
    `Completed.`,
  ];
  let step = 0;
  const mockChat = {
    chat: {
      completions: {
        async create() {
          const content = responses[step++] ?? 'Done';
          return { choices: [{ message: { content } }] };
        },
      },
    },
  };

  const agent = new HermesAgent({
    botMode: 'MARTINGALE',
    systemPrompt: MARTINGALE_SYSTEM_PROMPT,
    config: cfg,
    redis,
    gmgnClient: gmgn,
    telegramSendFn: async (_chatId, msg) => {
      notifications.push(msg);
    },
    martingaleManager: mgr,
    stakeEngine,
    redisNamespace: 'mgale:',
    walletPrivateKey: 'test-key',
    chatClient: mockChat,
    walletBalanceFetcher: async () => ({
      sol_balance: 2.5,
      usdc_balance: 625,
      total_usd: 1000,
    }),
  });

  await agent.processSignal(
    'Buy $BONK CA: DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    '@alpha',
  );
  assert.equal(await redis.scard('mgale:open_positions'), 1);
  assert.equal(notifications.length, 1);
  assert.match(notifications[0], /NEW TRADE/);

  // Second signal skipped because position is already open
  const beforeSteps = step;
  await agent.processSignal('Buy $WIF now', '@alpha');
  assert.equal(step, beforeSteps);

  // Price rises +36% -> monitor closes position & resets Martingale
  currentPrice = 1.36;
  await agent.checkOpenPositionsOnce();
  assert.equal(await redis.scard('mgale:open_positions'), 0);
  assert.equal(notifications.length, 2);
  assert.match(notifications[1], /TRADE CLOSED/);
});
