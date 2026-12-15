import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { createAuthGuards } from './auth-middleware.js';
import { MemoryApiStore } from './memory-store.js';
import { registerAuthRoutes, type AuthRouteOptions } from './routes/auth.js';
import {
  registerBillingRoutes,
  type BillingRouteOptions,
} from './routes/billing.js';
import {
  registerTradingRoutes,
  type TradingRouteOptions,
} from './routes/trading.js';
import type { ApiStore } from './store.js';

export interface CreateApiOptions {
  store?: ApiStore;
  trading?: TradingRouteOptions;
  billing?: BillingRouteOptions;
  auth?: AuthRouteOptions;
  corsOrigin?: string;
}

export async function createApi(
  ready: () => Promise<void>,
  level = 'info',
  options: CreateApiOptions = {},
) {
  const app = Fastify({
    logger: { level, serializers: { req: (req) => ({ method: req.method }) } },
    requestIdHeader: false,
  });
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    (req as typeof req & { rawJsonBody?: string }).rawJsonBody = body.toString('utf8');
    try { done(null, JSON.parse(body.toString('utf8'))); }
    catch (error) { done(error as Error, undefined); }
  });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
  const corsOrigin =
    options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:3000';
  app.addHook('onRequest', async (req, res) => {
    res.header('x-request-id', req.id);
    res.header('access-control-allow-origin', corsOrigin);
    res.header(
      'access-control-allow-methods',
      'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    );
    res.header(
      'access-control-allow-headers',
      'content-type,authorization,x-telegram-secret,x-admin-totp',
    );
    if (req.method === 'OPTIONS') {
      return res.code(204).send();
    }
  });
  app.get('/health', async () => ({ status: 'up' }));
  app.get('/ready', async (_req, res) => {
    try {
      await ready();
      return { status: 'ready' };
    } catch {
      return res.code(503).send({ status: 'unavailable' });
    }
  });

  const store = options.store ?? new MemoryApiStore();
  const guards = createAuthGuards(store);
  registerAuthRoutes(app, store, guards, options.auth);
  registerTradingRoutes(app, store, guards, options.trading);
  registerBillingRoutes(app, store, guards, options.billing);

  app.setErrorHandler((error, req, res) => {
    const status =
      error instanceof Error &&
      'statusCode' in error &&
      typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
    req.log.warn({ status }, 'Request failed');
    res.code(status).send({
      error: status === 429 ? 'Rate limit exceeded' : 'Request failed',
      requestId: req.id,
    });
  });
  return app;
}
