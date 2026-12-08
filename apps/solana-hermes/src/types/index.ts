export type BotMode = 'MARTINGALE' | 'SNIPER';

export interface ToolResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export interface HermesToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface MartingaleState {
  lossStreak: number;
  stakeMultiplier: number;
  lastStakeUsd: number;
  updatedAt: string;
}

export interface StakeResult {
  stake_usd: number;
  stake_percent: number;
  multiplier: number;
  loss_streak: number;
  capped_by_hard_limit: boolean;
  halted: boolean;
  halt_reason?: string;
}

export interface ExitCheckResult {
  shouldExit: boolean;
  reason?: 'TAKE_PROFIT' | 'STOP_LOSS';
  pnlPercent: number;
  pnlUsd: number;
}

export interface Position {
  id: string;
  botMode: BotMode;
  tokenSymbol: string;
  tokenMint: string;
  entryPrice: number;
  entryAmountUsd: number;
  tokenAmount: number;
  takeProfitPrice: number;
  stopLossPrice: number;
  txSignature: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt?: string;
}

export interface TokenInfo {
  symbol: string;
  name: string;
  mint: string;
  market_cap: number;
  liquidity_usd: number;
  is_honeypot: boolean;
  price_usd: number;
  volume_24h: number;
}

export interface SwapOutput {
  tx_signature: string;
  input_amount: number;
  output_amount: number;
  price_impact_pct: number;
}

export interface PriceOutput {
  price_usd: number;
  change_24h_pct: number;
  volume_24h: number;
  source: string;
  timestamp: string;
}

export interface WalletBalance {
  sol_balance: number;
  usdc_balance: number;
  total_usd: number;
}

export interface BotConfig {
  mode: BotMode;
  hermes: {
    baseUrl: string;
    apiKey: string;
    model: string;
  };
  gmgn: {
    endpoint: string;
    apiKey: string;
  };
  solana: {
    rpcUrl: string;
    rpcFallbackUrl: string;
  };
  redisUrl: string;
  birdeyeApiKey: string;
  confidenceThreshold: number;
  minBalanceSol: number;
  telegram: {
    botToken: string;
    ownerChatId: string;
    signalChannels: string[];
  };
  walletPrivateKey: string;
  redisNamespace: string;
  trade: {
    baseStakePercent: number;
    hardCapPercent: number;
    takeProfitPercent: number;
    stopLossPercent: number;
    dailyLossLimitPercent: number;
    signalDedupWindowSecs: number;
    pricePollingMs: number;
    slippageBps: number;
  };
}
