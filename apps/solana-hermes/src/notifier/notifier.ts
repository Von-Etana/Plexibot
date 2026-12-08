import type {
  BotMode,
  ExitCheckResult,
  MartingaleState,
  Position,
  StakeResult,
  SwapOutput,
} from '../types/index.js';

/**
 * Escapes Telegram MarkdownV2 reserved characters.
 */
export function escapeMdV2(input: string): string {
  return input.replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

function shortStr(val: string, head = 4, tail = 4): string {
  if (val.length <= head + tail + 3) return val;
  return `${val.slice(0, head)}...${val.slice(-tail)}`;
}

/**
 * Formats a MarkdownV2 notification when a trade is opened.
 */
export function formatTradeOpen(
  position: Position,
  stakeDecision: StakeResult,
  botMode: BotMode,
  tpPrice: number,
  slPrice: number,
): string {
  const tpPct = botMode === 'MARTINGALE' ? '+35%' : '+30%';
  return [
    `📈 *NEW TRADE* \\[${escapeMdV2(botMode)}\\]`,
    `Token: *${escapeMdV2(position.tokenSymbol)}* \\(\`${escapeMdV2(shortStr(position.tokenMint))}\`\\)`,
    `Stake: \\$${escapeMdV2(stakeDecision.stake_usd.toFixed(2))} \\(${escapeMdV2(String(stakeDecision.stake_percent))}% of wallet\\)`,
    `Entry: \\$${escapeMdV2(position.entryPrice.toPrecision(5))}`,
    `TP: \\$${escapeMdV2(tpPrice.toPrecision(5))} \\(${escapeMdV2(tpPct)}\\) \\| SL: \\$${escapeMdV2(slPrice.toPrecision(5))} \\(\\-30%\\)`,
    `Multiplier: ${escapeMdV2(String(stakeDecision.multiplier))}× \\| Streak: ${escapeMdV2(String(stakeDecision.loss_streak))}`,
    `TX: \`${escapeMdV2(shortStr(position.txSignature, 6, 6))}\``,
  ].join('\n');
}

/**
 * Formats a MarkdownV2 notification when a trade is closed.
 */
export function formatTradeClose(
  exit: ExitCheckResult,
  position: Position,
  exitPrice: number,
  _swapResult: SwapOutput,
  walletNowUsd: number,
  martingaleState?: MartingaleState,
): string {
  const emoji = exit.reason === 'TAKE_PROFIT' ? '✅' : '🛑';
  const sign = exit.pnlPercent >= 0 ? '\\+' : '';
  const lines = [
    `${emoji} *TRADE CLOSED* \\[${escapeMdV2(position.botMode)}\\]`,
    `Token: *${escapeMdV2(position.tokenSymbol)}*`,
    `P\\&L: ${sign}${escapeMdV2(exit.pnlPercent.toFixed(2))}% \\(\\$${escapeMdV2(exit.pnlUsd.toFixed(2))}\\)`,
    `Entry: \\$${escapeMdV2(position.entryPrice.toPrecision(5))} → Exit: \\$${escapeMdV2(exitPrice.toPrecision(5))}`,
    `Reason: ${escapeMdV2(exit.reason ?? 'CLOSED')}`,
    `Wallet now: \\$${escapeMdV2(walletNowUsd.toFixed(2))}`,
  ];
  if (position.botMode === 'MARTINGALE' && martingaleState) {
    const nextStake = position.entryAmountUsd * martingaleState.stakeMultiplier;
    lines.push(
      `Next stake: \\$${escapeMdV2(nextStake.toFixed(2))} \\(${escapeMdV2(String(martingaleState.stakeMultiplier))}×\\) \\| Streak: ${escapeMdV2(String(martingaleState.lossStreak))}`,
    );
  }
  return lines.join('\n');
}

export function formatSkipped(
  reason: string,
  tokenSymbol: string,
  confidence?: number,
): string {
  const conf =
    typeof confidence === 'number'
      ? ` \\(confidence: ${escapeMdV2(Math.round(confidence * 100) + '%')}\\)`
      : '';
  return `⏭ *SIGNAL SKIPPED*\nToken: *${escapeMdV2(tokenSymbol || 'UNKNOWN')}*\nReason: ${escapeMdV2(reason)}${conf}`;
}

export function formatHalted(
  reason: string,
  walletBalance: number,
  botMode: BotMode,
): string {
  return `🚨 *BOT HALTED* \\[${escapeMdV2(botMode)}\\]\nReason: ${escapeMdV2(reason)}\nWallet: \\$${escapeMdV2(walletBalance.toFixed(2))}`;
}

export function formatHoneypot(
  symbol: string,
  mint: string,
  liquidity: number,
): string {
  return `🍯 *HONEYPOT / RISK BLOCKED*\nToken: *${escapeMdV2(symbol)}* \\(\`${escapeMdV2(shortStr(mint))}\`\\)\nLiquidity: \\$${escapeMdV2(liquidity.toFixed(0))}`;
}

export function formatError(
  context: string,
  error: string,
  botMode: BotMode,
): string {
  return `⚠️ *ERROR* \\[${escapeMdV2(botMode)}\\]\nContext: ${escapeMdV2(context)}\nDetail: ${escapeMdV2(error)}`;
}
