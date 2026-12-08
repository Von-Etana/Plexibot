import type { FastifyReply, FastifyRequest } from 'fastify';
import { hashToken } from './crypto.js';
import type { ApiStore, SessionRecord, UserRecord } from './store.js';

export interface AuthContext {
  user: UserRecord;
  session: SessionRecord;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export function extractToken(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader === 'string') {
    for (const part of cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === 'plexi_session') {
        const val = rest.join('=').trim();
        if (val) return decodeURIComponent(val);
      }
    }
  }
  return null;
}

export function createAuthGuards(store: ApiStore) {
  async function requireAuth(req: FastifyRequest, res: FastifyReply) {
    const token = extractToken(req);
    if (!token) {
      return res.code(401).send({ error: 'Authentication required' });
    }
    const session = await store.findSessionByTokenHash(hashToken(token));
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      return res.code(401).send({ error: 'Invalid or expired session' });
    }
    const user = await store.findUserById(session.userId);
    if (!user) {
      return res.code(401).send({ error: 'User not found' });
    }
    req.auth = { user, session };
  }

  async function requireAdmin(req: FastifyRequest, res: FastifyReply) {
    await requireAuth(req, res);
    if (res.sent) return;
    if (req.auth?.user.role !== 'admin') {
      return res.code(403).send({ error: 'Admin access required' });
    }
  }

  return { requireAuth, requireAdmin };
}
