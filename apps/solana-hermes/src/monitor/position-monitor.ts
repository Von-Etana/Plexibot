import type { HermesAgent } from '../agent/hermes-agent.js';

/**
 * Coordinates periodic Take-Profit / Stop-Loss position monitoring.
 */
export class PositionMonitor {
  constructor(private readonly agent: HermesAgent) {}

  /**
   * Starts the polling loop on the underlying HermesAgent.
   */
  start(): void {
    this.agent.monitorPositions();
  }

  /**
   * Stops the polling loop cleanly.
   */
  stop(): void {
    this.agent.stopMonitor();
  }
}
