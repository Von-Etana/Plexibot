import { createServer } from 'node:http';
import postgres from 'postgres';
import { credentialKeyProvider, decrypt, type Envelope } from '@plexi/core';
import { SandboxExchange } from '@plexi/exchange';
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
import { runPaperCandle, type RunnerConfig } from './paper-runner.js';
import { PostgresStateStore } from './postgres-store.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = postgres(url, { connect_timeout: 5 });
const store = new PostgresStateStore(url);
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

async function poll(): Promise<void> {
  if (working || stopping) return;
  working = true;
  try {
    await ingestSandboxCandles();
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
