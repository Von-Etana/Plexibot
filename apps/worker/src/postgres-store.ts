import postgres from 'postgres';
import { createHash } from 'node:crypto';
import type { RunnerState, StateStore } from './paper-runner.js';

function stableId(value: string): string {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export class PostgresStateStore implements StateStore {
  private readonly sql: ReturnType<typeof postgres>;
  constructor(url: string) {
    this.sql = postgres(url);
  }
  async lastTime(botId: string): Promise<number> {
    const rows = await this
      .sql`select state->>'lastTime' as last_time from paper_runtime where bot_id=${botId}`;
    return rows.length ? Number(rows[0].last_time) : -1;
  }
  async transaction<T>(
    botId: string,
    initial: RunnerState,
    work: (state: RunnerState) => T,
  ): Promise<T> {
    const result = await this.sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${botId}, 0))`;
      const rows =
        await tx`select state from paper_runtime where bot_id=${botId}`;
      const state = rows.length
        ? (rows[0].state as RunnerState)
        : structuredClone(initial);
      const previousTime = state.lastTime;
      const output = work(state);
      if (state.lastTime !== previousTime) {
        const [bot] =
          await tx`select user_id, account_id, strategy_id from bots where id=${botId}`;
        if (!bot) throw new Error('Unknown paper bot');
        for (const [key, order] of Object.entries(state.broker.orders)) {
          const orderId = stableId(`order:${key}`);
          const signalId = order.intent.reduceOnly
            ? null
            : stableId(`signal:${key}`);
          if (signalId)
            await tx`insert into signals(id,bot_id,symbol,intent,details)
            values (${signalId},${botId},${order.intent.symbol},${order.intent.side},${tx.json({ key })}) on conflict(id) do nothing`;
          await tx`insert into orders(id,signal_id,bot_id,symbol,side,quantity,status,idempotency_key)
            values (${orderId},${signalId},${botId},${order.intent.symbol},${order.intent.side},${order.intent.quantity},'filled',${key}) on conflict(idempotency_key) do nothing`;
          await tx`insert into fills(id,order_id,external_id,quantity,price)
            values (${stableId(`fill:${key}`)},${orderId},${order.fill.id},${order.fill.quantity},${order.fill.price}) on conflict(id) do nothing`;
        }
        for (const position of state.positions)
          await tx`insert into positions(id,bot_id,strategy_id,symbol,side,quantity,entry_price,initial_r,stop_price,partial_closed)
          values (${stableId(`position:${position.id}`)},${botId},${bot.strategy_id},${position.symbol},${position.side},${position.quantity},${position.entry},${position.initialR},${position.stop},${position.partialClosed})
          on conflict(id) do update set quantity=excluded.quantity,stop_price=excluded.stop_price,partial_closed=excluded.partial_closed`;
        for (const event of state.events) {
          if (!event.positionId) continue;
          await tx`insert into position_events(id,position_id,kind,payload,idempotency_key)
            values (${stableId(`event:${event.key}`)},${stableId(`position:${event.positionId}`)},${event.kind},${tx.json({ key: event.key })},${event.key}) on conflict(idempotency_key) do nothing`;
        }
        for (const audit of state.audits) {
          await tx`insert into audit_log(id,user_id,action,details)
            values (${stableId(`risk:${audit.key}`)},${bot.user_id},'risk_decision',${tx.json({ key: audit.key, decision: audit.decision })}) on conflict(id) do nothing`;
          if (!audit.decision.approved)
            await tx`insert into risk_events(id,bot_id,reason,details)
            values (${stableId(`risk-event:${audit.key}`)},${botId},${audit.decision.reason},${tx.json({ key: audit.key })}) on conflict(id) do nothing`;
        }
        const latest = state.equity.at(-1);
        if (latest)
          await tx`insert into equity_snapshots(id,created_at,account_id,equity,currency)
          values (${stableId(`equity:${botId}:${latest.time}`)},to_timestamp(${latest.time} / 1000.0),${bot.account_id},${latest.value},'USD') on conflict(id) do nothing`;
      }
      await tx`insert into paper_runtime(bot_id,state) values (${botId},${tx.json(JSON.parse(JSON.stringify(state)))}) on conflict(bot_id) do update set state=excluded.state, updated_at=now()`;
      return { output };
    });
    return result.output;
  }
  async close(): Promise<void> {
    await this.sql.end();
  }
}
