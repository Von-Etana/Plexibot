import postgres from 'postgres';
import { Redis } from 'ioredis';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import { loadConfig } from '@plexi/config';
import { createApi } from './index.js';
import { PostgresApiStore } from './postgres-store.js';
const env = loadConfig(process.env);
process.env.EXECUTION_ENV = env.EXECUTION_ENV;
process.env.LIVE_TRADING_ENABLED = String(env.LIVE_TRADING_ENABLED);
process.env.SOLANA_NETWORK = env.SOLANA_NETWORK;
process.env.SOLANA_RPC_URL = env.SOLANA_RPC_URL;
process.env.PLEXI_TREASURY_SOLANA_ADDRESS = env.PLEXI_TREASURY_SOLANA_ADDRESS;
process.env.PLEXI_TREASURY_SOLANA_MINT = env.PLEXI_TREASURY_SOLANA_MINT;
const client = postgres(env.DATABASE_URL, {
  connect_timeout: 2,
  connection: { statement_timeout: 2000 },
});
const db = drizzle(client);
const redis = new Redis(env.REDIS_URL, {
  connectTimeout: 2000,
  commandTimeout: 2000,
  maxRetriesPerRequest: 0,
  enableOfflineQueue: false,
});
redis.on('error', () => {}); // Readiness reports dependency failures without logging connection strings.
const store = new PostgresApiStore(client);
const app = await createApi(
  async () => {
    const [rows] = await Promise.all([
      db.execute(sql`select version from schema_migrations where version=1`),
      redis.ping(),
    ]);
    if (rows.length !== 1) throw new Error('Missing schema');
  },
  env.LOG_LEVEL,
  { store },
);
app.addHook('onClose', async () => {
  redis.disconnect();
  await client.end({ timeout: 2 });
});
process.once('SIGTERM', () => void app.close());
await app.listen({ host: '0.0.0.0', port: env.API_PORT });
