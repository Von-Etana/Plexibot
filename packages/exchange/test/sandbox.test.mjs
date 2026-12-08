import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertTradeOnly, SandboxExchange } from '../src/sandbox.ts';
test('two venue permission shapes reject withdrawal and missing trade grants', () => {
  assert.doesNotThrow(() =>
    assertTradeOnly('bybit', {
      result: { readOnly: 0, permissions: { Spot: ['SpotTrade'], Wallet: [] } },
    }),
  );
  assert.doesNotThrow(() =>
    assertTradeOnly('okx', { data: [{ perm: 'read_only,trade' }] }),
  );
  for (const response of [
    {
      result: {
        readOnly: 0,
        permissions: { Spot: ['SpotTrade'], Wallet: ['Withdraw'] },
      },
    },
    { result: { readOnly: 1, permissions: { Spot: [], Wallet: [] } } },
    {},
  ])
    assert.throws(() => assertTradeOnly('bybit', response));
  for (const response of [
    { data: [{ perm: 'read_only,trade,withdraw' }] },
    { data: [{ perm: 'read_only' }] },
    {},
  ])
    assert.throws(() => assertTradeOnly('okx', response));
});
test('sandbox adapter requires risk approval and confirms a closed fill', async () => {
  let accepted = 0;
  const fake = {
    market: () => ({
      spot: true,
      limits: { amount: { min: 0.01 }, cost: { min: 5 } },
    }),
    amountToPrecision: (_symbol, amount) => String(amount),
    fetchTicker: async () => ({ last: 100 }),
    createOrder: async () => {
      accepted++;
      return { id: 'exchange-order' };
    },
    fetchOrder: async () => ({
      id: 'exchange-order',
      status: 'closed',
      filled: 1,
      average: 101,
      cost: 101,
      fee: { cost: 0.1 },
    }),
  };
  const adapter = new SandboxExchange('bybit', fake);
  const intent = {
    idempotencyKey: 'key',
    botId: 'b',
    strategyId: 's',
    symbol: 'BTC/USD',
    positionId: 'p',
    side: 'buy',
    quantity: 1,
    reduceOnly: false,
  };
  await assert.rejects(
    adapter.placeAfterRisk(intent, { approved: false, reason: 'KILL_SWITCH' }),
  );
  assert.equal(accepted, 0);
  assert.deepEqual(
    await adapter.placeAfterRisk(intent, {
      approved: true,
      quantity: 1,
      riskAmount: 5,
    }),
    {
      id: 'exchange-order',
      orderKey: 'key',
      quantity: 1,
      price: 101,
      fee: 0.1,
    },
  );
  await assert.rejects(
    adapter.placeAfterRisk(
      { ...intent, quantity: 0.01 },
      { approved: true, quantity: 0.01, riskAmount: 0.05 },
    ),
  );
  fake.fetchOrder = async () => ({ id: 'exchange-order', status: 'rejected' });
  await assert.rejects(
    adapter.placeAfterRisk(intent, {
      approved: true,
      quantity: 1,
      riskAmount: 5,
    }),
    /rejected/,
  );
});
