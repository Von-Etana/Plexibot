import { createServer } from 'node:http';
const server = createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/health') {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ service: 'telegram', status: 'up' }));
});
server.listen(8080, '0.0.0.0');
process.once('SIGTERM', () => server.close());
