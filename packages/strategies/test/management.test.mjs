import { test } from 'node:test';
import assert from 'node:assert/strict';
import { managePosition, confirmPartial } from '../src/management.ts';
const position = {
  id: 'p',
  botId: 'b',
  strategyId: 's',
  symbol: 'BTC/USD',
  side: 'long',
  entry: 100,
  initialR: 10,
  initialQuantity: 10,
  quantity: 10,
  stop: 90,
  partialClosed: false,
  partialFilled: 0,
  version: 0,
};
const market = { botId: 'b', strategyId: 's', price: 110, atr: 2 };
const config = {
  stepSize: 1,
  tickSize: 0.1,
  minNotional: 1,
  minStopDistance: 1,
};
test('long and short take a partial once and trail only after breakeven', () => {
  for (const side of ['long', 'short']) {
    const p = { ...position, side, stop: side === 'long' ? 90 : 110 };
    const m = { ...market, price: side === 'long' ? 110 : 90 };
    const [partial] = managePosition(p, m, config);
    assert.equal(partial.quantity, 5);
    assert.deepEqual(managePosition(p, m, config), [partial]);
    const partly = confirmPartial(p, 5, 2);
    assert.equal(partly.partialClosed, false);
    assert.equal(partly.quantity, 8);
    assert.deepEqual(managePosition(partly, m, config), [partial]);
    const filled = confirmPartial(partly, 5, 5);
    assert.equal(filled.partialClosed, true);
    assert.equal(confirmPartial(filled, 5, 5), filled);
    const restarted = JSON.parse(JSON.stringify(filled));
    const [breakeven] = managePosition(restarted, m, config);
    assert.equal(breakeven.kind, 'stop');
    assert.equal(breakeven.price, 100);
    restarted.stop = 100;
    const [trail] = managePosition(restarted, m, config);
    assert.equal(trail.price, side === 'long' ? 107 : 93);
    restarted.stop = trail.price;
    assert.deepEqual(managePosition(restarted, m, config), []);
    assert.deepEqual(
      managePosition(restarted, { ...m, atr: undefined }, config),
      [],
    );
  }
});
test('ownership, venue constraints, invalid fills and unavailable ATR', () => {
  for (const p of [
    { botId: 'other' },
    { strategyId: 'other' },
    { initialR: 0 },
    { partialFilled: -1 },
  ])
    assert.deepEqual(managePosition({ ...position, ...p }, market, config), []);
  assert.deepEqual(
    managePosition(position, { ...market, price: 109 }, config),
    [],
  );
  assert.deepEqual(
    managePosition(position, market, { ...config, minNotional: 1000 }),
    [],
  );
  assert.deepEqual(
    managePosition(position, market, { ...config, stepSize: 20 }),
    [],
  );
  const filled = confirmPartial(position, 5, 5);
  assert.deepEqual(
    managePosition(filled, market, { ...config, minStopDistance: 20 }),
    [],
  );
  for (const atr of [0, NaN, -1])
    assert.deepEqual(
      managePosition({ ...filled, stop: 100 }, { ...market, atr }, config),
      [],
    );
  assert.throws(() => confirmPartial(position, 0, 0));
  assert.throws(() => confirmPartial(position, 5, 6));
  assert.throws(() => confirmPartial({ ...position, quantity: 1 }, 5, 2));
  assert.throws(() => confirmPartial({ ...position, partialFilled: 2 }, 5, 1));
});
