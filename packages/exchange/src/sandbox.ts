import ccxt, { type Exchange } from 'ccxt';
import { z } from 'zod';
import {
  candleSchema,
  type Candle,
  type OrderIntent,
  type Fill,
} from '@plexi/core/trading';
import type { RiskDecision } from '@plexi/risk';

const credentialsSchema = z.object({
  venue: z.enum(['bybit', 'okx']),
  apiKey: z.string().min(1),
  secret: z.string().min(1),
  password: z.string().optional(),
});
export type SandboxCredentials = z.infer<typeof credentialsSchema>;
export function assertTradeOnly(
  venue: 'bybit' | 'okx',
  response: unknown,
): void {
  if (!response || typeof response !== 'object')
    throw new Error('Exchange permissions unavailable');
  const data = response as Record<string, unknown>;
  if (venue === 'bybit') {
    const result = data.result;
    if (!result || typeof result !== 'object')
      throw new Error('Exchange permissions unavailable');
    const key = result as Record<string, unknown>;
    const permissions = key.permissions;
    if (!permissions || typeof permissions !== 'object')
      throw new Error('Exchange permissions unavailable');
    const granted = permissions as Record<string, unknown>;
    if (
      key.readOnly !== 0 ||
      !Array.isArray(granted.Spot) ||
      !granted.Spot.includes('SpotTrade') ||
      !Array.isArray(granted.Wallet) ||
      granted.Wallet.includes('Withdraw')
    )
      throw new Error('Trade-only exchange key required');
    return;
  }
  const first = Array.isArray(data.data) ? data.data[0] : undefined;
  if (!first || typeof first !== 'object')
    throw new Error('Exchange permissions unavailable');
  const permissions = new Set(
    String((first as Record<string, unknown>).perm ?? '')
      .toLowerCase()
      .split(','),
  );
  if (!permissions.has('trade') || permissions.has('withdraw'))
    throw new Error('Trade-only exchange key required');
}

export class SandboxExchange {
  private constructor(
    private readonly venue: 'bybit' | 'okx',
    private readonly exchange: Exchange,
  ) {}
  static async connect(value: unknown): Promise<SandboxExchange> {
    const credentials = credentialsSchema.parse(value);
    if (credentials.venue === 'okx' && !credentials.password)
      throw new Error('OKX passphrase required');
    const Exchange = credentials.venue === 'bybit' ? ccxt.bybit : ccxt.okx;
    const exchange: Exchange = new Exchange({
      apiKey: credentials.apiKey,
      secret: credentials.secret,
      password: credentials.password,
      enableRateLimit: true,
      timeout: 15000,
    });
    exchange.setSandboxMode(true);
    try {
      await exchange.loadMarkets();
      const serverTime = await exchange.fetchTime();
      if (!serverTime || Math.abs(Date.now() - serverTime) > 30000)
        throw new Error('Exchange clock skew');
      const permissions =
        credentials.venue === 'bybit'
          ? await exchange.request(
              'v5/user/query-api',
              ['private', 'get'],
              'GET',
            )
          : await exchange.request(
              'account/config',
              ['private', 'get'],
              'GET',
              { simulatedTrading: '1' },
            );
      assertTradeOnly(credentials.venue, permissions);
      return new SandboxExchange(credentials.venue, exchange);
    } catch (error) {
      await exchange.close();
      throw error;
    }
  }
  async placeAfterRisk(
    intent: OrderIntent,
    decision: RiskDecision,
  ): Promise<Fill> {
    if (!decision.approved || intent.quantity > decision.quantity)
      throw new Error('Risk approval required');
    const market = this.exchange.market(intent.symbol);
    if (!market || market.spot !== true)
      throw new Error('Spot market required');
    const amount = Number(
      this.exchange.amountToPrecision(intent.symbol, intent.quantity),
    );
    if (!Number.isFinite(amount) || amount <= 0 || amount !== intent.quantity)
      throw new Error('Invalid quantity precision');
    if (market.limits.amount?.min && amount < market.limits.amount.min)
      throw new Error('Below minimum amount');
    if (market.limits.cost?.min) {
      const ticker = await this.exchange.fetchTicker(intent.symbol);
      if (!ticker.last || amount * ticker.last < market.limits.cost.min)
        throw new Error('Below minimum notional');
    }
    const params =
      this.venue === 'bybit'
        ? { orderLinkId: intent.idempotencyKey, category: 'spot' }
        : {
            clOrdId: intent.idempotencyKey,
            tdMode: 'cash',
            simulatedTrading: '1',
          };
    const accepted = await this.exchange.createOrder(
      intent.symbol,
      'market',
      intent.side,
      amount,
      undefined,
      params,
    );
    if (typeof accepted.id !== 'string' || !accepted.id)
      throw new Error('Order status uncertain; reconcile before retry');
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt)
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      let order;
      try {
        order = await this.exchange.fetchOrder(
          accepted.id,
          intent.symbol,
          params,
        );
      } catch (error) {
        if (
          error instanceof ccxt.NetworkError ||
          error instanceof ccxt.RateLimitExceeded
        )
          continue;
        throw error;
      }
      if (
        order.status === 'canceled' ||
        order.status === 'rejected' ||
        order.status === 'expired'
      )
        throw new Error('Exchange order rejected; reconcile fills');
      if (
        order.status === 'closed' &&
        order.filled === amount &&
        order.average &&
        order.cost !== undefined &&
        typeof order.id === 'string'
      ) {
        return {
          id: order.id,
          orderKey: intent.idempotencyKey,
          quantity: order.filled,
          price: order.average,
          fee: order.fee?.cost ?? 0,
        };
      }
    }
    throw new Error('Order fill unconfirmed; reconcile before retry');
  }
  async fetchClosedCandles(
    symbol: string,
    timeframe: string,
    since: number,
  ): Promise<Candle[]> {
    const duration = this.exchange.parseTimeframe(timeframe) * 1000;
    if (!Number.isFinite(duration) || duration <= 0)
      throw new Error('Invalid timeframe');
    const rows = await this.exchange.fetchOHLCV(symbol, timeframe, since, 500);
    return rows
      .filter((row) => row[0] !== undefined && row[0] + duration <= Date.now())
      .map((row) =>
        candleSchema.parse({
          time: row[0],
          open: row[1],
          high: row[2],
          low: row[3],
          close: row[4],
          volume: row[5],
        }),
      );
  }
  async close(): Promise<void> {
    await this.exchange.close();
  }
}
