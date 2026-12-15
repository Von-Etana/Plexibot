import { createServer } from 'node:http';
import postgres from 'postgres';
import { Connection, Keypair, VersionedTransaction } from '@solana/web3.js';
import { credentialKeyProvider, decrypt, type Envelope } from '@plexi/core';
import { JupiterSwapClient, SandboxExchange, SOL_MINT, type SolanaTokenSafety } from '@plexi/exchange';
import {
  bbrsi,
  cezlsma,
  donchian,
  grid,
  lrcutb,
  meanReversion,
  memeMomentum,
  memeSniperPullback,
  trend,
  twoMaAos,
} from '@plexi/strategies';
import {
  evaluateAndExecuteCopySwap,
  type CopyTradeConfig,
} from './copy-trade-runner.js';
import { runPaperCandle, type RunnerConfig } from './paper-runner.js';
import { PostgresStateStore } from './postgres-store.js';
import { SolanaWalletWatcher } from './solana-wallet-watcher.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = postgres(url, { connect_timeout: 5 });
const store = new PostgresStateStore(url);
const copyWatcher = process.env.SOLANA_RPC_URL
  ? new SolanaWalletWatcher(process.env.SOLANA_RPC_URL)
  : null;
const jupiterClient = new JupiterSwapClient({ apiKey: process.env.JUPITER_API_KEY });
let working = false;
let ready = false;
let stopping = false;
const strategies = {
  donchian,
  trend,
  grid,
  mean_reversion: meanReversion,
  cezlsma,
  lrcutb,
  bbrsi,
  two_ma_aos: twoMaAos,
  meme_momentum: memeMomentum,
  meme_sniper_pullback: memeSniperPullback,
};

async function ingestSandboxCandles(): Promise<void> {
  const accounts =
    await db`select distinct a.id::text, a.venue, c.timeframe, k.envelope
    from bots b join users u on u.id=b.user_id
    join exchange_accounts a on a.id=b.account_id
    join strategy_configs c on c.id=b.config_id
    join api_credentials k on k.account_id=a.id
    where a.mode='sandbox' and b.status='running'
      and u.paper_completed_at is not null and u.disclosed_at is not null`;
  for (const account of accounts) {
    const keyProvider = credentialKeyProvider(process.env);
    const secret = decrypt(
      account.envelope as Envelope,
      account.id,
      keyProvider,
    );
    let exchange: SandboxExchange | undefined;
    try {
      const credentials: unknown = JSON.parse(secret.toString('utf8'));
      if (
        !credentials ||
        typeof credentials !== 'object' ||
        !('venue' in credentials) ||
        credentials.venue !== account.venue
      )
        throw new Error('Credential venue mismatch');
      exchange = await SandboxExchange.connect(credentials);
      const [latest] =
        await db`select extract(epoch from max(time))*1000 as time from candles
        where venue=${account.venue} and symbol='BTC/USD' and timeframe=${account.timeframe}`;
      const since = latest?.time
        ? Number(latest.time) + 1
        : Date.now() - 30 * 86400000;
      const candles = await exchange.fetchClosedCandles(
        'BTC/USD',
        account.timeframe,
        since,
      );
      for (const candle of candles)
        await db`insert into candles(venue,symbol,timeframe,time,open,high,low,close,volume)
        values (${account.venue},'BTC/USD',${account.timeframe},to_timestamp(${candle.time} / 1000.0),${candle.open},${candle.high},${candle.low},${candle.close},${candle.volume})
        on conflict do nothing`;
    } finally {
      secret.fill(0);
      await exchange?.close();
    }
  }
}

async function fetchSolPriceUsd(): Promise<number> {
  const res = await fetch(`https://api.jup.ag/price/v2?ids=${SOL_MINT}`);
  if (!res.ok) return 0;
  const body = (await res.json()) as { data?: Record<string, { price?: string }> };
  return Number(body.data?.[SOL_MINT]?.price ?? 0);
}

async function fetchTokenSafety(mint: string): Promise<SolanaTokenSafety | null> {
  const endpoint = process.env.GMGN_MCP_ENDPOINT;
  const apiKey = process.env.GMGN_MCP_API_KEY;
  if (!endpoint || !apiKey) return null;
  try {
    const res = await fetch(`${endpoint.replace(/\/$/, '')}/tools/call`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
        'X-MCP-Version': '2024-11-05',
      },
      body: JSON.stringify({
        method: 'tools/call',
        params: { name: 'get_token_info', arguments: { token_address: mint } },
      }),
    });
    if (!res.ok) return null;
    const envelope = (await res.json()) as { result?: { content?: Array<{ text?: string }> } };
    const text = envelope.result?.content?.[0]?.text;
    if (!text) return null;
    const raw = JSON.parse(text) as {
      symbol?: string;
      is_honeypot?: boolean;
      liquidity_usd?: number;
      mint_authority_revoked?: boolean;
      freeze_authority_revoked?: boolean;
      top10_holder_percent?: number;
    };
    if (raw.is_honeypot) return null;
    return {
      mint,
      symbol: raw.symbol ?? mint.slice(0, 6),
      mintAuthorityRevoked: Boolean(raw.mint_authority_revoked),
      freezeAuthorityRevoked: Boolean(raw.freeze_authority_revoked),
      liquidityUsd: Number(raw.liquidity_usd ?? 0),
      top10HolderPercent: Number(raw.top10_holder_percent ?? 100),
    };
  } catch {
    return null;
  }
}

async function pollCopyTrades(): Promise<void> {
  if (process.env.SOLANA_COPY_WORKER_ENABLED === 'false' || !copyWatcher || !process.env.SOLANA_RPC_URL) {
    return;
  }
  const connection = new Connection(process.env.SOLANA_RPC_URL, 'confirmed');
  const rows = await db`
    select c.id::text, c.user_id::text, c.account_id::text, c.followed_wallet, c.status,
           c.sizing_mode, c.sizing_value::float8, c.max_per_trade::float8, c.max_daily::float8,
           c.max_slippage_bps, c.allowed_mints, c.blocked_mints, k.envelope
    from copy_trades c
    join exchange_accounts a on a.id = c.account_id
    join api_credentials k on k.account_id = a.id
    where c.status = 'active' and a.venue = 'solana_jupiter'
  `;

  for (const row of rows) {
    const bot: CopyTradeConfig = {
      id: String(row.id),
      userId: String(row.user_id),
      accountId: String(row.account_id),
      followedWallet: String(row.followed_wallet),
      status: String(row.status) as 'active' | 'paused',
      sizingMode: String(row.sizing_mode) as 'fixed' | 'percentage',
      sizingValue: Number(row.sizing_value),
      maxPerTrade: Number(row.max_per_trade),
      maxDaily: Number(row.max_daily),
      maxSlippageBps: Number(row.max_slippage_bps),
      allowedMints: (row.allowed_mints as string[]) ?? [],
      blockedMints: (row.blocked_mints as string[]) ?? [],
    };
    const envelope = row.envelope as Envelope;
    const swaps = await copyWatcher.fetchNewSwaps(bot.followedWallet);
    for (const swap of swaps) {
      await evaluateAndExecuteCopySwap(bot, swap, {
        minReserveLamports: BigInt(process.env.SOLANA_MIN_RESERVE_LAMPORTS ?? '10000000'),
        isKilled: async (userId) => {
          const switches = await db`
            select distinct on (scope) scope, enabled from kill_switch_events
            where scope='platform' or (scope='user' and user_id=${userId})
            order by scope, created_at desc, id desc
          `;
          return switches.some((s) => Boolean(s.enabled));
        },
        hasProcessed: async (userId, key) => {
          const [existing] = await db`
            select id from solana_transactions where user_id=${userId} and idempotency_key=${key} limit 1
          `;
          return Boolean(existing);
        },
        getDailySpentUsd: async (userId, accountId) => {
          const [agg] = await db`
            select coalesce(sum(amount_atomic::numeric), 0) as total
            from solana_transactions
            where user_id=${userId} and account_id=${accountId} and kind='swap'
              and status in ('pending','confirmed') and created_at >= date_trunc('day', now())
          `;
          const solPrice = await fetchSolPriceUsd();
          return (Number(agg?.total ?? 0) / 1_000_000_000) * solPrice;
        },
        getWalletBalanceLamports: async (accountId) => {
          const raw = decrypt(envelope, accountId, credentialKeyProvider(process.env));
          try {
            const secret = Uint8Array.from((JSON.parse(raw.toString('utf8')) as { secretKey: number[] }).secretKey);
            const kp = Keypair.fromSecretKey(secret);
            const bal = BigInt(await connection.getBalance(kp.publicKey));
            kp.secretKey.fill(0);
            return bal;
          } finally {
            raw.fill(0);
          }
        },
        getSolPriceUsd: fetchSolPriceUsd,
        checkTokenSafety: fetchTokenSafety,
        executeSwap: async (input) => {
          const raw = decrypt(envelope, input.accountId, credentialKeyProvider(process.env));
          try {
            const secret = Uint8Array.from((JSON.parse(raw.toString('utf8')) as { secretKey: number[] }).secretKey);
            const kp = Keypair.fromSecretKey(secret);
            try {
              const { order, fee } = await jupiterClient.createOrder({
                taker: kp.publicKey.toBase58(),
                inputMint: input.inputMint,
                outputMint: input.outputMint,
                amountAtomic: input.amountAtomic,
                slippageBps: input.slippageBps,
              });
              const tx = VersionedTransaction.deserialize(Buffer.from(order.transaction, 'base64'));
              tx.sign([kp]);
              const exec = await jupiterClient.execute(order.requestId, Buffer.from(tx.serialize()).toString('base64'));
              return {
                signature: exec.signature,
                status: exec.status === 'confirmed' ? 'confirmed' : 'pending',
                plexiFeeAtomic: fee.plexiFeeAtomic,
              };
            } finally {
              kp.secretKey.fill(0);
            }
          } finally {
            raw.fill(0);
          }
        },
        recordTransaction: async (tx) => {
          await db`
            insert into solana_transactions(user_id, account_id, kind, status, asset_mint, amount_atomic, plexi_fee_atomic, idempotency_key, signature, source_signature)
            values (${tx.userId}, ${tx.accountId}, ${tx.kind}, ${tx.status}, ${tx.assetMint}, ${tx.amountAtomic}, ${tx.plexiFeeAtomic}, ${tx.idempotencyKey}, ${tx.signature}, ${tx.sourceSignature})
            on conflict (user_id, idempotency_key) do nothing
          `;
        },
        recordJournalNote: async (note) => {
          await db`
            insert into trade_journal_notes(user_id, position_id, note, tags)
            values (${note.userId}, ${note.positionId}, ${note.note}, ${db.json(note.tags)})
          `;
        },
      });
    }
  }
}

async function poll(): Promise<void> {
  if (working || stopping) return;
  working = true;
  try {
    await ingestSandboxCandles();
    await pollCopyTrades();
    const bots =
      await db`select b.id::text, b.user_id::text, b.strategy_id::text, b.status, a.venue, a.mode, c.timeframe, c.params, s.slug
      from bots b join exchange_accounts a on a.id=b.account_id
      join strategy_configs c on c.id=b.config_id
      join strategies s on s.id=b.strategy_id where b.status='running' and a.mode='paper'`;
    for (const bot of bots) {
      const strategy = strategies[bot.slug as keyof typeof strategies];
      if (!strategy || bot.venue !== 'simulated') continue;
      const switches =
        await db`select distinct on (scope) scope, enabled from kill_switch_events
        where (scope='platform' or (scope='user' and user_id=${bot.user_id})
          or (scope='strategy' and strategy_id=${bot.strategy_id})
          or (scope='bot' and bot_id=${bot.id})) order by scope, created_at desc, id desc`;
      const killed = (scope: string) =>
        switches.some((row) => row.scope === scope && row.enabled);
      const rows =
        await db`select extract(epoch from time)*1000 as time, open::float8, high::float8, low::float8, close::float8, volume::float8
        from candles where venue=${bot.venue} and symbol='BTC/USD' and timeframe=${bot.timeframe} order by time`;
      const candles = rows.map((row) => ({
        time: Number(row.time),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume),
      }));
      const config: RunnerConfig = {
        cash: 10000,
        context: {
          botId: bot.id,
          strategyId: strategy.id,
          symbol: 'BTC/USD',
          timeframe: bot.timeframe,
          params: bot.params,
        },
        strategy,
        tickSize: 0.01,
        minStopDistance: 0.1,
        risk: {
          dayStartEquity: 10000,
          dailyLossPercent: 5,
          riskPercent: 1,
          stepSize: 0.01,
          minNotional: 5,
          maxOpenTrades: 1,
          maxExposure: 1000,
          maxCorrelatedExposure: 1000,
          maxQuoteAgeMs: 120000,
          maxSpreadBps: 10,
          exchangeErrors: 0,
          maxExchangeErrors: 3,
          platformKilled: killed('platform'),
          userKilled: killed('user'),
          strategyKilled: killed('strategy'),
          botKilled: killed('bot'),
        },
      };
      const lastTime = await store.lastTime(bot.id);
      for (let i = 0; i < candles.length; i++) {
        if (candles[i].time <= lastTime) continue;
        const state = await runPaperCandle(
          store,
          config,
          candles.slice(0, i + 1),
        );
        if (state.paused) {
          await db.begin(async (tx) => {
            const updated =
              await tx`update bots set status='paused' where id=${bot.id} and status='running' returning id`;
            if (updated.length)
              await tx`insert into risk_events(bot_id,reason,details) values (${bot.id},'RECONCILIATION_MISMATCH',${tx.json({ candleTime: candles[i].time })})`;
          });
          break;
        }
      }
    }
    ready = true;
  } catch (error) {
    ready = false;
    process.stderr.write(
      `Worker poll failed: ${error instanceof Error ? error.name : 'UnknownError'}\n`,
    );
  } finally {
    working = false;
  }
}
const server = createServer((req, res) => {
  if (req.method !== 'GET' || !['/health', '/ready'].includes(req.url ?? '')) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res
    .writeHead(req.url === '/ready' && !ready ? 503 : 200)
    .end(
      JSON.stringify({
        service: 'worker',
        status: req.url === '/ready' ? (ready ? 'ready' : 'unavailable') : 'up',
      }),
    );
});
server.listen(8080, '0.0.0.0');
const timer = setInterval(() => void poll(), 60000);
void poll();
process.once('SIGTERM', () => {
  stopping = true;
  clearInterval(timer);
  server.close();
  void Promise.all([store.close(), db.end()]);
});
