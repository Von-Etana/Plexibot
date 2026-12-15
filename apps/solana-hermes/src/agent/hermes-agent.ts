import { createHash, randomUUID } from 'node:crypto';
import OpenAI from 'openai';
import type {
  BotConfig,
  BotMode,
  Position,
  StakeResult,
  SwapOutput,
  TokenInfo,
  ToolResult,
  WalletBalance,
} from '../types/index.js';
import { createLogger, type BotLogger } from '../utils/logger.js';
import { redisKey, type RedisClientLike } from '../utils/redis.js';
import type { MartingaleManager } from '../engine/martingale.js';
import type { StakeEngine } from '../engine/stake-engine.js';
import type { SniperStakeEngine } from '../engine/sniper-stake-engine.js';
import { GmgnMcpClient, USDC_MINT } from './gmgn-mcp.js';
import {
  buildToolResponseMessage,
  hasToolCalls,
  parseToolCalls,
} from './hermes-tool-parser.js';
import { buildSystemPrompt } from './prompts/martingale-prompt.js';
import { TOOL_HANDLERS, TOOL_SCHEMAS, type ToolContext } from './tool-registry.js';
import {
  formatError,
  formatTradeClose,
  formatTradeOpen,
} from '../notifier/notifier.js';

export interface HermesChatClient {
  chat: {
    completions: {
      create(params: {
        model: string;
        messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
        temperature: number;
        max_tokens: number;
        stop: string[];
      }): Promise<{ choices: Array<{ message: { content: string | null } }> }>;
    };
  };
}

/**
 * Core Hermes 3/4 agentic trading loop with XML tool parsing, Redis guards, and position monitoring.
 */
export class HermesAgent {
  private readonly client: HermesChatClient;
  private readonly model: string;
  private readonly logger: BotLogger;
  private readonly fullSystemPrompt: string;
  private monitorTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly params: {
      botMode: BotMode;
      systemPrompt: string;
      config: BotConfig;
      redis: RedisClientLike;
      gmgnClient: GmgnMcpClient;
      telegramSendFn: (chatId: string, msg: string) => Promise<void>;
      martingaleManager?: MartingaleManager;
      stakeEngine?: StakeEngine;
      sniperStakeEngine?: SniperStakeEngine;
      redisNamespace: string;
      walletPrivateKey: string;
      chatClient?: HermesChatClient;
      walletBalanceFetcher?: () => Promise<WalletBalance>;
    },
  ) {
    this.client =
      params.chatClient ??
      new OpenAI({
        baseURL: params.config.hermes.baseUrl,
        apiKey: params.config.hermes.apiKey,
      });
    this.model = params.config.hermes.model;
    this.logger = createLogger(params.botMode);
    this.fullSystemPrompt = buildSystemPrompt(params.systemPrompt, TOOL_SCHEMAS);
  }

  /**
   * Executes one stateless Hermes agentic loop for an incoming Telegram signal.
   */
  async processSignal(rawMessage: string, sourceChannel: string): Promise<void> {
    const ns = this.params.redisNamespace;
    const hash = createHash('sha256').update(rawMessage.trim()).digest('hex');
    const dedupKey = redisKey(ns, 'dedup', hash);
    if (await this.params.redis.get(redisKey(ns, 'reconcile_required'))) {
      this.logger.warn('AGENT', 'Trade reconciliation required before another buy');
      return;
    }

    if (await this.params.redis.get(dedupKey)) {
      this.logger.info('AGENT', `Duplicate signal skipped (${hash.slice(0, 8)})`);
      return;
    }
    const lockKey = redisKey(ns, 'trade_reservation');
    const lockOwner = randomUUID();
    if (await this.params.redis.set(lockKey, lockOwner, 'EX', 120, 'NX') !== 'OK') {
      this.logger.info('AGENT', 'Another signal is being processed');
      return;
    }
    let uncertainTrade = false;
    let tradePersisted = false;
    let executedBuy: { swap: SwapOutput; outputMint: string; amountUsd: number } | null = null;
    try {

    const openSetKey = redisKey(ns, 'open_positions');
    if ((await this.params.redis.scard(openSetKey)) > 0) {
      this.logger.info('AGENT', 'Position already open, skipping signal');
      return;
    }

    const verifiedSafeMints = new Map<string, TokenInfo>();
    const lastSolBalance = { value: 0 };
    const ctx: ToolContext = {
      walletPrivateKey: this.params.walletPrivateKey,
      namespace: ns,
      botMode: this.params.botMode,
      config: this.params.config,
      redis: this.params.redis,
      gmgnClient: this.params.gmgnClient,
      telegramSendFn: this.params.telegramSendFn,
      martingaleManager: this.params.martingaleManager,
      stakeEngine: this.params.stakeEngine,
      sniperStakeEngine: this.params.sniperStakeEngine,
      verifiedSafeMints,
      lastSolBalance,
      walletBalanceFetcher: this.params.walletBalanceFetcher,
    };

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: this.fullSystemPrompt },
      { role: 'user', content: `Channel: ${sourceChannel}\nSignal: ${rawMessage}` },
    ];

    let lastStake: StakeResult | null = null;

    const deadline = Date.now() + 90_000;
    let iteration = 0;

    while (iteration < 15 && Date.now() < deadline) {
      iteration++;
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages,
        temperature: 0,
        max_tokens: 1024,
        stop: ['<|im_end|>'],
      });

      const content = response.choices[0]?.message?.content ?? '';
      messages.push({ role: 'assistant', content });

      if (!hasToolCalls(content)) break;

      const toolCalls = parseToolCalls(content, (raw) => {
        this.logger.warn('PARSER', `Skipped malformed <tool_call>: ${raw.slice(0, 80)}`);
      });

      for (const toolCall of toolCalls) {
        const result = await this.dispatchTool(toolCall.name, toolCall.arguments, ctx);
        if (toolCall.name === 'gmgn_execute_swap' && !result.success) uncertainTrade = true;
        messages.push({
          role: 'user',
          content: buildToolResponseMessage(toolCall.name, result),
        });

        if (
          (toolCall.name === 'calculate_stake' || toolCall.name === 'calculate_flat_stake') &&
          result.success &&
          result.data
        ) {
          lastStake = result.data as StakeResult;
        }
        if (
          toolCall.name === 'gmgn_execute_swap' &&
          result.success &&
          result.data &&
          String(toolCall.arguments.input_mint ?? '') === USDC_MINT
        ) {
          executedBuy = {
            swap: result.data as SwapOutput,
            outputMint: String(toolCall.arguments.output_mint),
            amountUsd: Number(toolCall.arguments.amount_usd),
          };
        }
      }
    }

    if (iteration >= 15) {
      this.logger.warn('AGENT', 'Hermes agent loop hit max 15 iterations');
    }

    if (executedBuy) {
      const tokenInfo = verifiedSafeMints.get(executedBuy.outputMint);
      const entryPrice = tokenInfo?.price_usd ?? 1;
      const targets =
        this.params.botMode === 'MARTINGALE' && this.params.stakeEngine
          ? this.params.stakeEngine.exitTargets(entryPrice)
          : this.params.sniperStakeEngine!.exitTargets(entryPrice);

      const pos: Position = {
        id: randomUUID(),
        botMode: this.params.botMode,
        tokenSymbol: tokenInfo?.symbol ?? 'TOKEN',
        tokenMint: executedBuy.outputMint,
        entryPrice,
        entryAmountUsd: executedBuy.amountUsd,
        tokenAmount: executedBuy.swap.output_amount,
        takeProfitPrice: targets.takeProfitPrice,
        stopLossPrice: targets.stopLossPrice,
        txSignature: executedBuy.swap.tx_signature,
        status: 'OPEN',
        openedAt: new Date().toISOString(),
      };

      await this.params.redis.set(redisKey(ns, 'position', pos.id), JSON.stringify(pos));
      await this.params.redis.set(redisKey(ns, 'position_by_mint', pos.tokenMint), pos.id);
      await this.params.redis.sadd(openSetKey, pos.tokenMint);
      tradePersisted = true;
      await this.params.redis.set(
        dedupKey,
        '1',
        'EX',
        this.params.config.trade.signalDedupWindowSecs,
      );

      if (this.params.config.telegram.ownerChatId && lastStake) {
        await this.params.telegramSendFn(
          this.params.config.telegram.ownerChatId,
          formatTradeOpen(
            pos,
            lastStake,
            this.params.botMode,
            targets.takeProfitPrice,
            targets.stopLossPrice,
          ),
        );
      }
    }
    } finally {
      if (uncertainTrade || (executedBuy && !tradePersisted)) {
        await this.params.redis.set(redisKey(ns, 'reconcile_required'), '1');
      }
      await this.params.redis.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        1, lockKey, lockOwner,
      );
    }
  }

  /**
   * Dispatches a single tool call by name; always returns ToolResult and never throws.
   */
  async dispatchTool(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<ToolResult<unknown>> {
    const handler = TOOL_HANDLERS[name];
    if (!handler) {
      return { success: false, error: `Unknown tool: ${name}` };
    }
    try {
      return await handler(args, ctx);
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : `Tool ${name} error`,
      };
    }
  }

  /**
   * Starts periodic Take-Profit / Stop-Loss monitoring for open positions.
   */
  monitorPositions(): void {
    if (this.monitorTimer) return;
    this.monitorTimer = setInterval(() => {
      void this.checkOpenPositionsOnce().catch((err) => {
        this.logger.error(
          'MONITOR',
          err instanceof Error ? err.message : 'Position monitor error',
        );
      });
    }, this.params.config.trade.pricePollingMs);
  }

  /**
   * Stops the position monitor interval cleanly.
   */
  stopMonitor(): void {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
  }

  /**
   * Runs one pass over open positions in Redis and exits any position hitting TP or SL.
   */
  async checkOpenPositionsOnce(): Promise<void> {
    const ns = this.params.redisNamespace;
    const openSetKey = redisKey(ns, 'open_positions');
    const mints = await this.params.redis.smembers(openSetKey);

    for (const mint of mints) {
      const posId = await this.params.redis.get(redisKey(ns, 'position_by_mint', mint));
      if (!posId) continue;
      const rawPos = await this.params.redis.get(redisKey(ns, 'position', posId));
      if (!rawPos) continue;
      const pos = JSON.parse(rawPos) as Position;

      const priceRes = await this.params.gmgnClient.getPrice(mint);
      if (!priceRes.success || !priceRes.data) continue;

      const exit =
        this.params.botMode === 'MARTINGALE' && this.params.stakeEngine
          ? this.params.stakeEngine.checkExitCondition(
              pos.entryPrice,
              priceRes.data.price_usd,
              pos.entryAmountUsd,
            )
          : this.params.sniperStakeEngine!.checkExitCondition(
              pos.entryPrice,
              priceRes.data.price_usd,
              pos.entryAmountUsd,
            );

      if (!exit.shouldExit || !exit.reason) continue;

      const sellRes = await this.params.gmgnClient.swap({
        wallet_private_key: this.params.walletPrivateKey,
        input_mint: mint,
        output_mint: USDC_MINT,
        amount_usd: pos.entryAmountUsd,
        slippage_bps: this.params.config.trade.slippageBps,
      });

      if (!sellRes.success || !sellRes.data) {
        if (this.params.config.telegram.ownerChatId) {
          await this.params.telegramSendFn(
            this.params.config.telegram.ownerChatId,
            formatError('Exit Swap', sellRes.error ?? 'Unknown', this.params.botMode),
          );
        }
        continue;
      }

      let mState;
      if (this.params.botMode === 'MARTINGALE' && this.params.martingaleManager) {
        mState =
          exit.reason === 'TAKE_PROFIT'
            ? await this.params.martingaleManager.recordWin(pos.entryAmountUsd)
            : await this.params.martingaleManager.recordLoss(pos.entryAmountUsd);
      }

      const closedPos: Position = {
        ...pos,
        status: 'CLOSED',
        closedAt: new Date().toISOString(),
      };
      await this.params.redis.set(redisKey(ns, 'position', pos.id), JSON.stringify(closedPos));
      await this.params.redis.srem(openSetKey, mint);
      await this.params.redis.del(redisKey(ns, 'position_by_mint', mint));

      if (this.params.config.telegram.ownerChatId) {
        const msg = formatTradeClose(
          exit,
          closedPos,
          priceRes.data.price_usd,
          sellRes.data,
          0,
          mState,
        );
        await this.params.telegramSendFn(this.params.config.telegram.ownerChatId, msg);
      }
    }
  }
}
