export interface RetryOptions {
  attempts: number;
  baseMs: number;
  factor: number;
}

/**
 * Retries an async operation with exponential backoff.
 */
export async function retry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = { attempts: 3, baseMs: 500, factor: 2 },
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < options.attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < options.attempts - 1) {
        const delay = options.baseMs * Math.pow(options.factor, i);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastErr;
}
