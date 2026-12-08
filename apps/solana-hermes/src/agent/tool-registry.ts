import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import type {
  BotConfig,
  BotMode,
  MartingaleState,
  PriceOutput,
  StakeResult,
  SwapOutput,
  TokenInfo,
  ToolResult,
  ToolSchema,
  WalletBalance,
} from '../types/index.js';
import type { RedisClientLike } from '../utils/redis.js';
import type { MartingaleManager } from '../engine/martingale.js';
import type { StakeEngine } from '../engine/stake-engine.js';
import type { SniperStakeEngine } from '../engine/sniper-stake-engine.js';
import { GmgnMcpClient, SOL_MINT, USDC_MINT } from './gmgn-mcp.js';

export const TOOL_SCHEMAS: ToolSchema[] = [
  {
    name: 'parse_signal',
    description:
      'Extract structured trade signal from a raw Telegram message. Return action BUY/SELL/SKIP, token symbol, mint address if present, and a confidence score 0-1. If no mint in message, set token_mint to empty string.',
    parameters: {
      type: 'object',
      properties: {
        raw_message: { type: 'string', description: 'Raw Telegram signal text' },
        source_channel: { type: 'string', description: 'Originating Telegram channel' },
      },
      required: ['raw_message', 'source_channel'],
    },
  },
  {
    name: 'get_wallet_balance',
    description:
      'Fetch the current SOL and USDC balance of the trading wallet. Always call this before calculate_stake.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'calculate_stake',
    description:
      'Calculate the correct trade stake in USD applying Martingale rules. Returns halted:true if daily loss limit is breached or wallet below 1 SOL.',
    parameters: {
      type: 'object',
      properties: {
        wallet_total_usd: { type: 'number', description: 'Total wallet balance in USD' },
      },
      required: ['wallet_total_usd'],
    },
  },
  {
    name: 'calculate_flat_stake',
    description:
      'Calculate a flat 10% stake with no Martingale. Used by Sniper Bot only.',
    parameters: {
      type: 'object',
      properties: {
        wallet_total_usd: { type: 'number', description: 'Total wallet balance in USD' },
      },
      required: ['wallet_total_usd'],
    },
  },
  {
    name: 'gmgn_get_token_info',
    description:
      'Fetch token metadata and safety info via GMGN MCP. ALWAYS call this before any BUY to check for honeypots. If is_honeypot is true, abort the trade immediately.',
    parameters: {
      type: 'object',
      properties: {
        token_mint: { type: 'string', description: 'Solana SPL mint address' },
        token_symbol: { type: 'string', description: 'Token ticker symbol' },
      },
      required: [],
    },
  },
  {
    name: 'gmgn_execute_swap',
    description:
      'Execute a token swap via GMGN MCP autotrading. For BUY: input_mint=USDC, output_mint=token. For SELL: input_mint=token, output_mint=USDC.',
    parameters: {
      type: 'object',
      properties: {
        input_mint: { type: 'string', description: 'Input token mint' },
        output_mint: { type: 'string', description: 'Output token mint' },
        amount_usd: { type: 'number', description: 'Trade size in USD' },
        slippage_bps: { type: 'number', description: 'Max slippage in basis points' },
      },
      required: ['input_mint', 'output_mint', 'amount_usd', 'slippage_bps'],
    },
  },
  {
    name: 'gmgn_check_price',
    description: 'Get the current USD price of a token via GMGN MCP.',
    parameters: {
      type: 'object',
      properties: {
        token_mint: { type: 'string', description: 'Solana token mint address' },
      },
      required: ['token_mint'],
    },
  },
  {
    name: 'evaluate_exit_condition',
    description:
      'Calculate whether the current price triggers a take-profit or stop-loss exit. Pure calculation — no external calls.',
    parameters: {
      type: 'object',
      properties: {
        entry_price: { type: 'number', description: 'Entry price in USD' },
        current_price: { type: 'number', description: 'Current price in USD' },
        bot_mode: { type: 'string', description: 'MARTINGALE or SNIPER' },
      },
      required: ['entry_price', 'current_price', 'bot_mode'],
    },
  },
  {
    name: 'update_martingale_state',
    description:
      'Record a win or loss to update the Martingale streak and next stake multiplier. Only call this AFTER a confirmed exit swap. Bot A only.',
    parameters: {
      type: 'object',
      properties: {
        exit_reason: { type: 'string', description: 'TAKE_PROFIT or STOP_LOSS' },
        stake_usd: { type: 'number', description: 'Closed trade stake in USD' },
      },
      required: ['exit_reason', 'stake_usd'],
    },
  },
  {
    name: 'send_notification',
    description:
      'Send a Telegram message to the bot owner. Call after every trade event: open, close, skip, halt, or honeypot detected.',
    parameters: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Telegram MarkdownV2 message' },
      },
      required: ['message'],
    },
  },
];

export interface ToolContext {
  walletPrivateKey: string;
  namespace: string;
  botMode: BotMode;
  config: BotConfig;
  redis: RedisClientLike;
  gmgnClient: GmgnMcpClient;
  telegramSendFn: (chatId: string, msg: string) => Promise<void>;
  martingaleManager?: MartingaleManager;
  stakeEngine?: StakeEngine;
  sniperStakeEngine?: SniperStakeEngine;
  verifiedSafeMints?: Map<string, TokenInfo>;
  lastSolBalance?: { value: number };
  walletBalanceFetcher?: () => Promise<WalletBalance>;
}

export type ToolHandlerFn = (
  args: Record<string, unknown>,
  ctx: ToolContext,
) => Promise<ToolResult<unknown>>;

function decodePublicKey(base58Key: string): PublicKey {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let num = 0n;
  for (const ch of base58Key) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base58 private key');
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  for (const ch of base58Key) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  return Keypair.fromSecretKey(Uint8Array.from(bytes)).publicKey;
}

const SOLANA_MINT_RE = /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/;
const SYMBOL_RE = /\$([A-Za-z0-9]{2,12})\b/;

export const TOOL_HANDLERS: Record<string, ToolHandlerFn> = {
  async parse_signal(args) {
    try {
      const raw = String(args.raw_message ?? '');
      const mintMatch = raw.match(SOLANA_MINT_RE);
      const symMatch = raw.match(SYMBOL_RE);
      const tokenMint = mintMatch ? mintMatch[1] : '';
      const tokenSymbol = symMatch ? symMatch[1].toUpperCase() : '';
      const isSell = /\b(sell|exit|take profits?|close)\b/i.test(raw);
      const isBuy = /\b(buy|entry|ape|long|launch|pump)\b/i.test(raw) || Boolean(tokenMint);

      let action: 'BUY' | 'SELL' | 'SKIP' = 'SKIP';
      let confidence = 0.2;
      let reasoning = 'No actionable token identified';

      if (isSell && tokenSymbol) {
        action = 'SELL';
        confidence = 0.8;
        reasoning = `Detected exit call for ${tokenSymbol}`;
      } else if (isBuy && tokenMint) {
        action = 'BUY';
        confidence = 0.88;
        reasoning = `Detected Solana CA ${tokenMint}`;
      } else if (isBuy && tokenSymbol) {
        action = 'BUY';
        confidence = 0.7;
        reasoning = `Detected symbol ${tokenSymbol} without CA`;
      }

      return {
        success: true,
        data: {
          action,
          token_symbol: tokenSymbol,
          token_mint: tokenMint,
          confidence,
          reasoning,
        },
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'parse_signal failed',
      };
    }
  },

  async get_wallet_balance(_args, ctx): Promise<ToolResult<WalletBalance>> {
    try {
      if (ctx.walletBalanceFetcher) {
        const bal = await ctx.walletBalanceFetcher();
        if (ctx.lastSolBalance) ctx.lastSolBalance.value = bal.sol_balance;
        return { success: true, data: bal };
      }
      if (!ctx.walletPrivateKey) {
        return { success: false, error: 'Wallet private key not configured' };
      }
      const pubkey = decodePublicKey(ctx.walletPrivateKey);
      const conn = new Connection(ctx.config.solana.rpcUrl, 'confirmed');
      const lamports = await conn.getBalance(pubkey);
      const solBalance = lamports / 1_000_000_000;

      let usdcBalance = 0;
      try {
        const accounts = await conn.getParsedTokenAccountsByOwner(pubkey, {
          mint: new PublicKey(USDC_MINT),
        });
        for (const acc of accounts.value) {
          const parsed = acc.account.data.parsed as {
            info?: { tokenAmount?: { uiAmount?: number } };
          };
          usdcBalance += parsed.info?.tokenAmount?.uiAmount ?? 0;
        }
      } catch {
        // Ignore token account lookup errors; SOL balance still applies
      }

      const solPriceRes = await ctx.gmgnClient.getPrice(SOL_MINT);
      const solUsd = solPriceRes.success && solPriceRes.data ? solPriceRes.data.price_usd : 150;
      const totalUsd = Number((solBalance * solUsd + usdcBalance).toFixed(2));
      if (ctx.lastSolBalance) ctx.lastSolBalance.value = solBalance;

      return {
        success: true,
        data: {
          sol_balance: solBalance,
          usdc_balance: usdcBalance,
          total_usd: totalUsd,
        },
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'get_wallet_balance failed',
      };
    }
  },

  async calculate_stake(args, ctx): Promise<ToolResult<StakeResult>> {
    try {
      if (!ctx.stakeEngine) {
        return { success: false, error: 'StakeEngine only available in MARTINGALE mode' };
      }
      const totalUsd = Number(args.wallet_total_usd ?? 0);
      const solBal = ctx.lastSolBalance?.value ?? 0;
      const result = await ctx.stakeEngine.calculate(totalUsd, solBal);
      return { success: true, data: result };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'calculate_stake failed',
      };
    }
  },

  async calculate_flat_stake(args, ctx): Promise<ToolResult<StakeResult>> {
    try {
      if (!ctx.sniperStakeEngine) {
        return { success: false, error: 'SniperStakeEngine only available in SNIPER mode' };
      }
      const totalUsd = Number(args.wallet_total_usd ?? 0);
      const solBal = ctx.lastSolBalance?.value ?? 0;
      const result = ctx.sniperStakeEngine.calculate(totalUsd, solBal);
      return { success: true, data: result };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'calculate_flat_stake failed',
      };
    }
  },

  async gmgn_get_token_info(args, ctx): Promise<ToolResult<TokenInfo>> {
    try {
      const res = await ctx.gmgnClient.getTokenInfo({
        token_mint: args.token_mint ? String(args.token_mint) : undefined,
        token_symbol: args.token_symbol ? String(args.token_symbol) : undefined,
      });
      if (res.success && res.data && ctx.verifiedSafeMints) {
        ctx.verifiedSafeMints.set(res.data.mint, res.data);
      }
      return res;
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'gmgn_get_token_info failed',
      };
    }
  },

  async gmgn_execute_swap(args, ctx): Promise<ToolResult<SwapOutput>> {
    try {
      const inputMint = String(args.input_mint ?? '');
      const outputMint = String(args.output_mint ?? '');
      const amountUsd = Number(args.amount_usd ?? 0);
      const slippageBps = Number(args.slippage_bps ?? ctx.config.trade.slippageBps);

      // Programmatic hard gates on BUY: minimum 1 SOL + mandatory honeypot & liquidity check
      if (inputMint === USDC_MINT) {
        const solBal = ctx.lastSolBalance?.value ?? 0;
        if (solBal < ctx.config.minBalanceSol) {
          return {
            success: false,
            error: `Halted: SOL balance (${solBal.toFixed(3)}) below minimum ${ctx.config.minBalanceSol} SOL`,
          };
        }
        const info = ctx.verifiedSafeMints?.get(outputMint);
        if (!info) {
          return {
            success: false,
            error: 'Honeypot gate: gmgn_get_token_info must be called before BUY',
          };
        }
        if (info.is_honeypot) {
          return { success: false, error: `Aborted: ${info.symbol} flagged as honeypot` };
        }
        if (info.liquidity_usd < 10_000) {
          return {
            success: false,
            error: `Aborted: liquidity $${info.liquidity_usd} below $10,000 minimum`,
          };
        }
      }

      return await ctx.gmgnClient.swap({
        wallet_private_key: ctx.walletPrivateKey,
        input_mint: inputMint,
        output_mint: outputMint,
        amount_usd: amountUsd,
        slippage_bps: slippageBps,
      });
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'gmgn_execute_swap failed',
      };
    }
  },

  async gmgn_check_price(args, ctx): Promise<ToolResult<PriceOutput>> {
    try {
      return await ctx.gmgnClient.getPrice(String(args.token_mint ?? ''));
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'gmgn_check_price failed',
      };
    }
  },

  async evaluate_exit_condition(args, ctx) {
    try {
      const entry = Number(args.entry_price ?? 0);
      const current = Number(args.current_price ?? 0);
      const mode = String(args.bot_mode ?? ctx.botMode);
      const tp = mode === 'SNIPER' ? 30 : 35;
      const sl = 30;
      const pnlPct = ((current - entry) / entry) * 100;
      const reason =
        pnlPct >= tp ? 'TAKE_PROFIT' : pnlPct <= -sl ? 'STOP_LOSS' : 'HOLD';
      return {
        success: true,
        data: {
          should_exit: reason !== 'HOLD',
          reason,
          pnl_pct: Number(pnlPct.toFixed(2)),
          pnl_usd: 0,
        },
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'evaluate_exit_condition failed',
      };
    }
  },

  async update_martingale_state(args, ctx): Promise<ToolResult<MartingaleState & { next_stake_usd: number }>> {
    try {
      if (ctx.botMode !== 'MARTINGALE' || !ctx.martingaleManager) {
        return { success: false, error: 'Martingale state only available in MARTINGALE mode' };
      }
      const exitReason = String(args.exit_reason ?? '');
      const stakeUsd = Number(args.stake_usd ?? 0);
      const state =
        exitReason === 'TAKE_PROFIT'
          ? await ctx.martingaleManager.recordWin(stakeUsd)
          : await ctx.martingaleManager.recordLoss(stakeUsd);
      return {
        success: true,
        data: { ...state, next_stake_usd: stakeUsd * state.stakeMultiplier },
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'update_martingale_state failed',
      };
    }
  },

  async send_notification(args, ctx) {
    try {
      const message = String(args.message ?? '');
      if (ctx.config.telegram.ownerChatId) {
        await ctx.telegramSendFn(ctx.config.telegram.ownerChatId, message);
      }
      return { success: true, data: { success: true } };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'send_notification failed',
      };
    }
  },
};
