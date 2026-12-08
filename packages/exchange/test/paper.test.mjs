import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PaperBroker, createPaperState } from '../src/index.ts';
const order = {
  idempotencyKey: 'open',
  botId: 'b',
  strategyId: 's',
  symbol: 'BTC/USD',
  positionId: 'p',
  side: 'buy',
  quantity: 10,
  reduceOnly: false,
};
test('fill accounting, restart idempotency and rejected reduction', () => {
  let broker = new PaperBroker(createPaperState(10000));
  const fill = broker.execute(order, 100);
  assert.ok(fill.price > 100);
  assert.ok(fill.fee > 0);
  broker = new PaperBroker(JSON.parse(JSON.stringify(broker.state)));
  const cash = broker.state.cash;
  assert.deepEqual(broker.execute(order, 110), fill);
  assert.equal(broker.state.cash, cash);
  assert.throws(() => broker.execute({ ...order, quantity: 11 }, 100));
  assert.throws(() =>
    broker.execute({ ...order, idempotencyKey: 'bad', reduceOnly: true }, 100),
  );
  assert.equal(Object.keys(broker.state.orders).length, 1);
  broker.execute(
    { ...order, idempotencyKey: 'close', side: 'sell', reduceOnly: true },
    110,
  );
  assert.equal(broker.state.quantities.p, 0);
});
