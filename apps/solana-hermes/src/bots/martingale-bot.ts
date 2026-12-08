import { buildConfig } from '../config/index.js';
import { createRedisClient } from '../utils/redis.js';
import { createLogger } from '../utils/logger.js';
import { MartingaleManager } from '../engine/martingale.js';
import { StakeEngine } from '../engine/stake-engine.js';
import { GmgnMcpClient } from '../agent/gmgn-mcp.js';
import { HermesAgent } from '../agent/hermes-agent.js';
import { MARTINGALE_SYSTEM_PROMPT } from '../agent/prompts/martingale-prompt.js';
import { TOOL_HANDLERS } from '../agent/tool-registry.js';
import { TelegramListener } from '../listener/telegram-listener.js';
import { PositionMonitor } from '../monitor/position-monitor.js';

async function main() {
  const config = buildConfig('MGALE');
  const logger = createLogger('MARTINGALE');
  const redis = createRedisClient(config.redisUrl);
  const martingaleManager = new MartingaleManager(redis, config.redisNamespace);
  const stakeEngine = new StakeEngine(martingaleManager, config);
  const gmgnClient = new GmgnMcpClient(
    config.gmgn.endpoint,
    config.gmgn.apiKey,
    config.solana.rpcUrl,
  );
  const listener = new TelegramListener(config);
  const sendFn = (chatId: string, msg: string) => listener.sendMessage(chatId, msg);

  const agent = new HermesAgent({
    botMode: 'MARTINGALE',
    systemPrompt: MARTINGALE_SYSTEM_PROMPT,
    config,
    redis,
    gmgnClient,
    telegramSendFn: sendFn,
    martingaleManager,
    stakeEngine,
    redisNamespace: config.redisNamespace,
    walletPrivateKey: config.walletPrivateKey,
  });

  const monitor = new PositionMonitor(agent);

  const balRes = await TOOL_HANDLERS.get_wallet_balance(
    {},
    {
      walletPrivateKey: config.walletPrivateKey,
      namespace: config.redisNamespace,
      botMode: 'MARTINGALE',
      config,
      redis,
      gmgnClient,
      telegramSendFn: sendFn,
    },
  );
  const balData = balRes.data as { sol_balance?: number; total_usd?: number } | undefined;
  const totalUsd = balData?.total_usd ?? 0;
  const solBal = balData?.sol_balance ?? 0;
  stakeEngine.initDaySnapshot(totalUsd);

  logger.info(
    'BOOT',
    `[HERMES MARTINGALE BOT] Model: ${config.hermes.model} | SOL: ${solBal.toFixed(3)} (min ${config.minBalanceSol}) | Balance: $${totalUsd.toFixed(2)}`,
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
    await martingaleManager.disconnect();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
