import { z } from 'zod';
import type { Action, Position } from '@plexi/core/trading';

export const managementSchema = z.object({
  partialClosePercent: z.number().positive().lt(100).default(50),
  atrMultiplier: z.number().positive().default(1.5),
  stepSize: z.number().positive(),
  tickSize: z.number().positive(),
  minNotional: z.number().nonnegative(),
  minStopDistance: z.number().nonnegative(),
});
export type ManagementConfig = z.input<typeof managementSchema>;
export function managePosition(
  position: Position,
  market: {
    botId: string;
    strategyId: string;
    price: number;
    atr?: number;
  },
  config: ManagementConfig,
): Action[] {
  const settings = managementSchema.parse(config);
  if (
    position.botId !== market.botId ||
    position.strategyId !== market.strategyId
  )
    return [];
  if (
    ![
      position.entry,
      position.initialR,
      position.initialQuantity,
      position.quantity,
      position.stop,
      market.price,
    ].every((n) => Number.isFinite(n) && n > 0)
  )
    return [];
  if (!Number.isFinite(position.partialFilled) || position.partialFilled < 0)
    return [];
  const direction = position.side === 'long' ? 1 : -1;
  const profit = (market.price - position.entry) * direction;
  if (!position.partialClosed) {
    if (profit < position.initialR) return [];
    const quantity =
      Math.floor(
        (position.initialQuantity * settings.partialClosePercent) /
          100 /
          settings.stepSize,
      ) * settings.stepSize;
    if (
      quantity <= 0 ||
      quantity >= position.initialQuantity ||
      quantity * market.price < settings.minNotional ||
      (position.initialQuantity - quantity) * market.price <
        settings.minNotional
    )
      return [];
    // The same target and key are used until the exchange confirms the whole partial.
    return [
      {
        kind: 'partial',
        positionId: position.id,
        quantity,
        idempotencyKey: `${position.id}:partial`,
      },
    ];
  }
  const breakeven = (position.stop - position.entry) * direction >= 0;
  let target = position.entry;
  if (breakeven) {
    if (
      market.atr === undefined ||
      !Number.isFinite(market.atr) ||
      market.atr <= 0
    )
      return [];
    target = market.price - direction * market.atr * settings.atrMultiplier;
  }
  // Round toward the market so a breakeven stop cannot round back into a loss.
  const price =
    (direction === 1
      ? Math.ceil(target / settings.tickSize)
      : Math.floor(target / settings.tickSize)) * settings.tickSize;
  if (
    price <= 0 ||
    (price - position.stop) * direction <= 0 ||
    (market.price - price) * direction < settings.minStopDistance ||
    (market.price - price) * direction <= 0
  )
    return [];
  return [
    {
      kind: 'stop',
      positionId: position.id,
      price,
      idempotencyKey: `${position.id}:stop:${price}`,
    },
  ];
}

/** Apply cumulative confirmed fill quantity, never request acceptance. */
export function confirmPartial(
  position: Position,
  requested: number,
  cumulativeFilled: number,
): Position {
  if (
    ![requested, cumulativeFilled].every(Number.isFinite) ||
    requested <= 0 ||
    requested >= position.initialQuantity ||
    cumulativeFilled < position.partialFilled ||
    cumulativeFilled > requested
  )
    throw new Error('Invalid partial fill');
  const delta = cumulativeFilled - position.partialFilled;
  if (delta > position.quantity)
    throw new Error('Fill exceeds remaining position');
  if (delta === 0) return position;
  return {
    ...position,
    quantity: position.quantity - delta,
    partialFilled: cumulativeFilled,
    partialClosed: cumulativeFilled === requested,
    version: position.version + 1,
  };
}
