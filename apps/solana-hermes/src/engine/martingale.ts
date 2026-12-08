import type { MartingaleState } from '../types/index.js';
import { redisKey, type RedisClientLike } from '../utils/redis.js';

const DEFAULT_STATE: MartingaleState = {
  lossStreak: 0,
  stakeMultiplier: 1,
  lastStakeUsd: 0,
  updatedAt: new Date(0).toISOString(),
};

/**
 * Manages persistent Martingale streak and multiplier state in Redis for Bot A.
 */
export class MartingaleManager {
  private readonly stateKey: string;

  constructor(
    private readonly redis: RedisClientLike,
    namespace: string,
  ) {
    this.stateKey = redisKey(namespace, 'martingale', 'state');
  }

  /**
   * Reads the current Martingale state from Redis.
   */
  async getState(): Promise<MartingaleState> {
    const raw = await this.redis.get(this.stateKey);
    if (!raw) return { ...DEFAULT_STATE, updatedAt: new Date().toISOString() };
    try {
      return JSON.parse(raw) as MartingaleState;
    } catch {
      return { ...DEFAULT_STATE, updatedAt: new Date().toISOString() };
    }
  }

  /**
   * Resets loss streak and stake multiplier to 1x after a Take-Profit exit.
   */
  async recordWin(closedStakeUsd: number): Promise<MartingaleState> {
    const next: MartingaleState = {
      lossStreak: 0,
      stakeMultiplier: 1,
      lastStakeUsd: closedStakeUsd,
      updatedAt: new Date().toISOString(),
    };
    await this.redis.set(this.stateKey, JSON.stringify(next));
    return next;
  }

  /**
   * Increments loss streak and doubles stake multiplier (2^lossStreak) after a Stop-Loss exit.
   */
  async recordLoss(closedStakeUsd: number): Promise<MartingaleState> {
    const current = await this.getState();
    const lossStreak = current.lossStreak + 1;
    const next: MartingaleState = {
      lossStreak,
      stakeMultiplier: Math.pow(2, lossStreak),
      lastStakeUsd: closedStakeUsd,
      updatedAt: new Date().toISOString(),
    };
    await this.redis.set(this.stateKey, JSON.stringify(next));
    return next;
  }

  /**
   * Resets Martingale state in Redis.
   */
  async reset(): Promise<void> {
    await this.redis.del(this.stateKey);
  }

  /**
   * Closes the underlying Redis connection.
   */
  async disconnect(): Promise<void> {
    await this.redis.quit();
  }
}
