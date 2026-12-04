import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/index.ts';
test('validates service protocols and ports', () => {
  const env = {
    DATABASE_URL: 'postgres://localhost/db',
    REDIS_URL: 'redis://localhost',
  };
  assert.equal(loadConfig(env).API_PORT, 3001);
  for (const bad of [
    { API_PORT: '0' },
    { REDIS_URL: 'https://localhost' },
    { DATABASE_URL: 'bad' },
  ])
    assert.throws(() => loadConfig({ ...env, ...bad }));
});
