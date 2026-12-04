import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
export async function createApi(ready: () => Promise<void>, level = 'info') {
  const app = Fastify({
    logger: { level, serializers: { req: (req) => ({ method: req.method }) } },
    requestIdHeader: false,
  });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
  app.addHook('onRequest', async (req, res) => {
    res.header('x-request-id', req.id);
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
  app.setErrorHandler((error, req, res) => {
    const status =
      error instanceof Error &&
      'statusCode' in error &&
      typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
    req.log.warn({ status }, 'Request failed');
    res
      .code(status)
      .send({
        error: status === 429 ? 'Rate limit exceeded' : 'Request failed',
        requestId: req.id,
      });
  });
  return app;
}
