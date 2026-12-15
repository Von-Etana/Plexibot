import { Redis } from 'ioredis';

/**
 * Builds a namespaced Redis key consistently across both bots.
 */
export function redisKey(namespace: string, ...parts: string[]): string {
  const ns = namespace.endsWith(':') ? namespace : `${namespace}:`;
  return `${ns}${parts.join(':')}`;
}

export interface RedisClientLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
  set(key: string, value: string, mode: 'EX', seconds: number, condition: 'NX'): Promise<unknown>;
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
  del(key: string): Promise<number>;
  smembers(key: string): Promise<string[]>;
  sadd(key: string, ...members: string[]): Promise<number>;
  srem(key: string, ...members: string[]): Promise<number>;
  scard(key: string): Promise<number>;
  quit(): Promise<unknown>;
}

/**
 * Creates a configured ioredis client.
 */
export function createRedisClient(url: string): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });
  return client;
}
