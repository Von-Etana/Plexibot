import { z } from 'zod';
import type { Fill, OrderIntent } from '@plexi/core/trading';
export { SandboxExchange, assertTradeOnly } from './sandbox.js';
export {
  SolanaDexExchange,
  assertSafeSolanaToken,
  DEFAULT_SOLANA_SAFETY,
  SOL_MINT,
  USDC_MINT,
  type SolanaTokenSafety,
  type SolanaAccountConfig,
  type JupiterQuote,
} from './solana.js';

const orderSchema = z.object({
  idempotencyKey: z.string().min(1),
  botId: z.string().min(1),
  strategyId: z.string().min(1),
  symbol: z.string().min(1),
  positionId: z.string().min(1),
  side: z.enum(['buy', 'sell']),
  quantity: z.number().positive(),
  reduceOnly: z.boolean(),
});
export interface PaperOrder {
  intent: OrderIntent;
  fill: Fill;
}
export interface PaperState {
  cash: number;
  orders: Record<string, PaperOrder>;
  quantities: Record<string, number>;
}
export function createPaperState(cash: number): PaperState {
  z.number().positive().parse(cash);
  return { cash, orders: {}, quantities: {} };
}
export class PaperBroker {
  constructor(
    readonly state: PaperState,
    readonly feeBps = 10,
    readonly slippageBps = 5,
  ) {
    z.number().min(0).max(1000).parse(feeBps);
    z.number().min(0).max(1000).parse(slippageBps);
  }
  execute(value: OrderIntent, quote: number): Fill {
    const intent = orderSchema.parse(value);
    const existing = Object.hasOwn(this.state.orders, intent.idempotencyKey)
      ? this.state.orders[intent.idempotencyKey]
      : undefined;
    if (existing) {
      if (JSON.stringify(existing.intent) !== JSON.stringify(intent))
        throw new Error('Idempotency conflict');
      return existing.fill;
    }
    z.number().positive().parse(quote);
    const current = Object.hasOwn(this.state.quantities, intent.positionId)
      ? this.state.quantities[intent.positionId]
      : 0;
    const signed = intent.quantity * (intent.side === 'buy' ? 1 : -1);
    if (
      intent.reduceOnly &&
      (current === 0 ||
        Math.sign(current) === Math.sign(signed) ||
        Math.abs(signed) > Math.abs(current) + 1e-10)
    )
      throw new Error('Invalid reduce-only order');
    const price =
      quote *
      (1 + ((intent.side === 'buy' ? 1 : -1) * this.slippageBps) / 10000);
    const fee = (price * intent.quantity * this.feeBps) / 10000;
    const cash = this.state.cash - signed * price - fee;
    if (!Number.isFinite(cash) || (!intent.reduceOnly && cash < 0))
      throw new Error('Insufficient paper funds');
    const fill = {
      id: intent.idempotencyKey,
      orderKey: intent.idempotencyKey,
      quantity: intent.quantity,
      price,
      fee,
    };
    Object.defineProperty(this.state.orders, intent.idempotencyKey, {
      value: { intent, fill },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(this.state.quantities, intent.positionId, {
      value: current + signed,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    this.state.cash = cash;
    return fill;
  }
}
