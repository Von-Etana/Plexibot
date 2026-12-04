import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../src/index.ts';
test('health, dependency readiness, request IDs and throttling', async (t) => {
  let available = true;
  const app = await createApi(async () => {
    if (!available) throw Error();
  }, 'silent');
  t.after(() => app.close());
  const health = await app.inject('/health');
  assert.equal(health.statusCode, 200);
  assert.ok(health.headers['x-request-id']);
  assert.equal((await app.inject('/ready')).statusCode, 200);
  available = false;
  assert.equal((await app.inject('/ready')).statusCode, 503);
  let last;
  for (let n = 0; n < 120; n++) last = await app.inject('/health');
  assert.equal(last.statusCode, 429);
});
