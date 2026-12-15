import 'dotenv/config';
import { z } from 'zod';
import type { BotConfig, BotMode } from '../types/index.js';
const booleanEnv = z.preprocess((value) => typeof value === 'string' ? value.toLowerCase() === 'true' : value, z.boolean());

const sharedSchema = z.object({
  HERMES_BASE_URL: z.string().url().default('https://inference-api.nousresearch.com/v1'),
  HERMES_API_KEY: z.string().min(1).default('ollama'),
  HERMES_MODEL: z.string().min(1).default('NousResearch/Hermes-4-70B'),
  GMGN_MCP_ENDPOINT: z.string().url().default('https://gmgn.ai/mcp'),
  GMGN_MCP_API_KEY: z.string().default(''),
  EXECUTION_ENV: z.enum(['paper', 'sandbox', 'production-live']).default('paper'),
  LIVE_TRADING_ENABLED: booleanEnv.default(false),
  SOLANA_NETWORK: z.enum(['devnet', 'mainnet-beta']).default('devnet'),
  SOLANA_RPC_URL: z.string().url().default('https://api.devnet.solana.com'),
  SOLANA_RPC_FALLBACK_URL: z.string().url().default('https://api.devnet.solana.com'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  BIRDEYE_API_KEY: z.string().default(''),
  CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.65),
  MIN_BALANCE_SOL: z.coerce.number().min(0.1).default(1.0),
});

/**
 * Loads and validates configuration for either the Martingale ("MGALE") or Sniper ("SNIPER") bot.
 */
export function buildConfig(
  prefix: 'MGALE' | 'SNIPER',
  env: Record<string, string | undefined> = process.env,
): BotConfig {
  const shared = sharedSchema.parse(env);
  if (shared.EXECUTION_ENV === 'production-live' && !shared.LIVE_TRADING_ENABLED) throw new Error('production-live requires LIVE_TRADING_ENABLED=true');
  if (shared.EXECUTION_ENV !== 'production-live' && shared.SOLANA_NETWORK === 'mainnet-beta') throw new Error('mainnet-beta requires production-live');
  const mode: BotMode = prefix === 'MGALE' ? 'MARTINGALE' : 'SNIPER';

  const get = (key: string, fallback: string) => env[`${prefix}_${key}`] ?? fallback;

  const defaults =
    prefix === 'MGALE'
      ? {
          ns: 'mgale:',
          baseStake: '0.10',
          hardCap: '0.40',
          tp: '35',
          sl: '30',
          dailyLoss: '50',
        }
      : {
          ns: 'sniper:',
          baseStake: '0.10',
          hardCap: '0.15',
          tp: '30',
          sl: '30',
          dailyLoss: '40',
        };

  const prefixedSchema = z.object({
    TELEGRAM_BOT_TOKEN: z.string().default(''),
    TELEGRAM_OWNER_CHAT_ID: z.string().default(''),
    TELEGRAM_SIGNAL_CHANNELS: z.string().default(''),
    WALLET_PRIVATE_KEY: z.string().default(''),
    REDIS_NAMESPACE: z.string().min(1).default(defaults.ns),
    BASE_STAKE_PERCENT: z.coerce.number().positive().max(0.5).default(Number(defaults.baseStake)),
    HARD_CAP_PERCENT: z.coerce.number().positive().max(0.5).default(Number(defaults.hardCap)),
    TAKE_PROFIT_PERCENT: z.coerce.number().positive().max(500).default(Number(defaults.tp)),
    STOP_LOSS_PERCENT: z.coerce.number().positive().max(95).default(Number(defaults.sl)),
    DAILY_LOSS_LIMIT_PERCENT: z.coerce.number().positive().max(95).default(Number(defaults.dailyLoss)),
    SIGNAL_DEDUP_WINDOW_SECS: z.coerce.number().int().min(10).default(300),
    PRICE_POLLING_MS: z.coerce.number().int().min(1000).default(5000),
    SLIPPAGE_BPS: z.coerce.number().int().min(10).max(2000).default(150),
  });

  const p = prefixedSchema.parse({
    TELEGRAM_BOT_TOKEN: get('TELEGRAM_BOT_TOKEN', ''),
    TELEGRAM_OWNER_CHAT_ID: get('TELEGRAM_OWNER_CHAT_ID', ''),
    TELEGRAM_SIGNAL_CHANNELS: get('TELEGRAM_SIGNAL_CHANNELS', ''),
    WALLET_PRIVATE_KEY: get('WALLET_PRIVATE_KEY', ''),
    REDIS_NAMESPACE: get('REDIS_NAMESPACE', defaults.ns),
    BASE_STAKE_PERCENT: get('BASE_STAKE_PERCENT', defaults.baseStake),
    HARD_CAP_PERCENT: get('HARD_CAP_PERCENT', defaults.hardCap),
    TAKE_PROFIT_PERCENT: get('TAKE_PROFIT_PERCENT', defaults.tp),
    STOP_LOSS_PERCENT: get('STOP_LOSS_PERCENT', defaults.sl),
    DAILY_LOSS_LIMIT_PERCENT: get('DAILY_LOSS_LIMIT_PERCENT', defaults.dailyLoss),
    SIGNAL_DEDUP_WINDOW_SECS: get('SIGNAL_DEDUP_WINDOW_SECS', '300'),
    PRICE_POLLING_MS: get('PRICE_POLLING_MS', '5000'),
    SLIPPAGE_BPS: get('SLIPPAGE_BPS', '150'),
  });

  return {
    mode,
    hermes: {
      baseUrl: shared.HERMES_BASE_URL,
      apiKey: shared.HERMES_API_KEY,
      model: shared.HERMES_MODEL,
    },
    gmgn: {
      endpoint: shared.GMGN_MCP_ENDPOINT,
      apiKey: shared.GMGN_MCP_API_KEY,
    },
    solana: {
      rpcUrl: shared.SOLANA_RPC_URL,
      rpcFallbackUrl: shared.SOLANA_RPC_FALLBACK_URL,
    },
    redisUrl: shared.REDIS_URL,
    birdeyeApiKey: shared.BIRDEYE_API_KEY,
    confidenceThreshold: shared.CONFIDENCE_THRESHOLD,
    minBalanceSol: shared.MIN_BALANCE_SOL,
    telegram: {
      botToken: p.TELEGRAM_BOT_TOKEN,
      ownerChatId: p.TELEGRAM_OWNER_CHAT_ID,
      signalChannels: p.TELEGRAM_SIGNAL_CHANNELS.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    },
    walletPrivateKey: p.WALLET_PRIVATE_KEY,
    redisNamespace: p.REDIS_NAMESPACE,
    trade: {
      baseStakePercent: p.BASE_STAKE_PERCENT,
      hardCapPercent: p.HARD_CAP_PERCENT,
      takeProfitPercent: p.TAKE_PROFIT_PERCENT,
      stopLossPercent: p.STOP_LOSS_PERCENT,
      dailyLossLimitPercent: p.DAILY_LOSS_LIMIT_PERCENT,
      signalDedupWindowSecs: p.SIGNAL_DEDUP_WINDOW_SECS,
      pricePollingMs: p.PRICE_POLLING_MS,
      slippageBps: p.SLIPPAGE_BPS,
    },
  };
}
