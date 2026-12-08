import { buildConfig } from '../config/index.js';
import { createRedisClient } from '../utils/redis.js';
import { createLogger } from '../utils/logger.js';
import { SniperStakeEngine } from '../engine/sniper-stake-engine.js';
import { GmgnMcpClient } from '../agent/gmgn-mcp.js';
import { HermesAgent } from '../agent/hermes-agent.js';
import { SNIPER_SYSTEM_PROMPT } from '../agent/prompts/sniper-prompt.js';
import { TOOL_HANDLERS } from '../agent/tool-registry.js';
import { TelegramListener } from '../listener/telegram-listener.js';
import { PositionMonitor } from '../monitor/position-monitor.js';

async function main() {
  const config = buildConfig('SNIPER');
  const logger = createLogger('SNIPER');
  const redis = createRedisClient(config.redisUrl);
  const sniperStakeEngine = new SniperStakeEngine(config);
  const gmgnClient = new GmgnMcpClient(
    config.gmgn.endpoint,
    config.gmgn.apiKey,
    config.solana.rpcUrl,
  );
  const listener = new TelegramListener(config);
  const sendFn = (chatId: string, msg: string) => listener.sendMessage(chatId, msg);

  const agent = new HermesAgent({
    botMode: 'SNIPER',
    systemPrompt: SNIPER_SYSTEM_PROMPT,
    config,
    redis,
    gmgnClient,
    telegramSendFn: sendFn,
    sniperStakeEngine,
    redisNamespace: config.redisNamespace,
    walletPrivateKey: config.walletPrivateKey,
  });

  const monitor = new PositionMonitor(agent);

  const balRes = await TOOL_HANDLERS.get_wallet_balance(
    {},
    {
      walletPrivateKey: config.walletPrivateKey,
      namespace: config.redisNamespace,
      botMode: 'SNIPER',
      config,
      redis,
      gmgnClient,
      telegramSendFn: sendFn,
    },
  );
  const balData = balRes.data as { sol_balance?: number; total_usd?: number } | undefined;
  const totalUsd = balData?.total_usd ?? 0;
  const solBal = balData?.sol_balance ?? 0;
  sniperStakeEngine.initDaySnapshot(totalUsd);

  logger.info(
    'BOOT',
    `[HERMES SNIPER BOT] Model: ${config.hermes.model} | SOL: ${solBal.toFixed(3)} (min ${config.minBalanceSol}) | Balance: $${totalUsd.toFixed(2)}`,
  );

  listener.onSignal(async (rawMessage, sourceChannel) => {
    await agent.processSignal(rawMessage, sourceChannel);
  });

  monitor.start();
  await listener.start();

  const shutdown = async (signal: string) => {
    logger.info('SHUTDOWN', `Received ${signal}`);
    monitor.stop();
    listener.stop(signal);
    logger.info('SHUTDOWN', `Final recorded balance: $${totalUsd.toFixed(2)}`);
    await redis.quit();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
