# Phase 1 signal rules

EMA trend emits a long or short signal only when the fast and slow EMA cross on a completed candle. The first EMA is seeded with the arithmetic mean of its lookback. Donchian emits a signal when a completed close breaks the preceding `period` candle highs or lows. Both calculate a Wilder ATR stop using the selected period and multiplier. The worker evaluates one candle close once and forwards a signal to the risk engine.

The management module stores entry risk. A confirmed partial fill closes half of the original quantity by default, then moves the stop to breakeven. A subsequent evaluation can trail by ATR. The remaining quantity, tick size, quantity step, minimum notional and minimum stop distance constrain the action.
