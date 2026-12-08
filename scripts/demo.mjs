import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

function compose(...args) {
  return execFileSync('docker', ['compose', ...args], {
    encoding: 'utf8',
    timeout: 120000,
  }).trim();
}
async function waitFor(url, check) {
  const deadline = Date.now() + 120000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      await check(response);
      return;
    } catch (error) {
      lastError = error;
      await delay(1500);
    }
  }
  throw lastError;
}
await waitFor('http://127.0.0.1:3001/ready', async (response) =>
  assert.equal((await response.json()).status, 'ready'),
);
await waitFor('http://127.0.0.1:3000', async (response) =>
  assert.match(await response.text(), /Paper trading environment/),
);
compose('run', '--rm', 'migrate');
const rows = compose(
  'exec',
  '-T',
  'db',
  'psql',
  '-U',
  'plexi',
  '-Atc',
  `select (select count(*) from schema_migrations where version=1),(select count(*) from exchange_accounts where id='00000000-0000-4000-8000-000000000002' and mode='paper'),(select count(*) from candles where venue='simulated' and symbol='BTC/USD' and timeframe='1m' and time >= '2025-01-01' and time < '2025-01-01 01:00Z'),(select count(*) from timescaledb_information.hypertables where hypertable_name='candles')`,
);
assert.equal(rows, '1|1|60|1');
const phaseOneRows = compose(
  'exec',
  '-T',
  'db',
  'psql',
  '-U',
  'plexi',
  '-Atc',
  "select (select count(*) from candles where venue='simulated' and symbol='BTC/USD'),(select count(*) from bots where id='00000000-0000-4000-8000-000000000005')",
);
assert.equal(phaseOneRows, '63|1');
for (const service of ['worker', 'telegram']) {
  const result = compose(
    'exec',
    '-T',
    service,
    'node',
    '--input-type=module',
    '-e',
    "console.log(await (await fetch('http://localhost:8080/health')).text())",
  );
  assert.deepEqual(JSON.parse(result), { service, status: 'up' });
}
const research = compose(
  'exec',
  '-T',
  'research',
  'python',
  '-c',
  "import urllib.request; print(urllib.request.urlopen('http://localhost:8080/health').read().decode())",
);
assert.equal(JSON.parse(research).status, 'up');
const deadline = Date.now() + 120000;
let paperRows = '';
while (Date.now() < deadline) {
  paperRows = compose(
    'exec',
    '-T',
    'db',
    'psql',
    '-U',
    'plexi',
    '-Atc',
    "select (select count(*) from orders where bot_id='00000000-0000-4000-8000-000000000005'),(select count(*) from fills f join orders o on o.id=f.order_id where o.bot_id='00000000-0000-4000-8000-000000000005'),(select count(*) from positions where bot_id='00000000-0000-4000-8000-000000000005'),(select count(*) from equity_snapshots where account_id='00000000-0000-4000-8000-000000000002')",
  );
  if (paperRows.split('|').every((value) => Number(value) > 0)) break;
  await delay(2000);
}
assert.ok(
  paperRows.split('|').every((value) => Number(value) > 0),
  `Paper projection missing: ${paperRows}`,
);
console.log(
  `Ready: web, API, worker, Telegram and research. Migration replay preserved one demo account, 63 candles and the hypertable. Paper rows (orders|fills|positions|equity): ${paperRows}.`,
);
