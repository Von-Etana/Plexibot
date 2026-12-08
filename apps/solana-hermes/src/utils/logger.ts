import type { BotMode } from '../types/index.js';

export interface BotLogger {
  info(module: string, message: string): void;
  warn(module: string, message: string): void;
  error(module: string, message: string): void;
}

/**
 * Creates a structured logger formatted as [ISO_TIMESTAMP][MARTINGALE|SNIPER][MODULE] message.
 */
export function createLogger(mode: BotMode): BotLogger {
  const format = (module: string, message: string) =>
    `[${new Date().toISOString()}][${mode}][${module}] ${message}`;
  return {
    info(module, message) {
      console.log(format(module, message));
    },
    warn(module, message) {
      console.warn(format(module, message));
    },
    error(module, message) {
      console.error(format(module, message));
    },
  };
}
