from fastapi import FastAPI
from pydantic import BaseModel, Field, model_validator
from typing import Literal
from math import sqrt

app = FastAPI(title="Plexi Research", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict[str, str]:
    return {"service": "research", "status": "up"}


class Candle(BaseModel):
    time: int = Field(ge=0)
    open: float = Field(gt=0)
    high: float = Field(gt=0)
    low: float = Field(gt=0)
    close: float = Field(gt=0)
    volume: float = Field(ge=0)

    @model_validator(mode="after")
    def valid_range(self):
        if self.low > min(self.open, self.close) or self.high < max(self.open, self.close):
            raise ValueError("Invalid candle range")
        return self


class BacktestRequest(BaseModel):
    strategy: Literal[
        "donchian", "trend", "grid", "mean_reversion",
        "cezlsma", "lrcutb", "bbrsi", "two_ma_aos",
        "meme_momentum", "meme_sniper_pullback"
    ]
    candles: list[Candle]
    period: int = Field(default=20, ge=2, le=1000)
    fast: int = Field(default=10, ge=2, le=500)
    slow: int = Field(default=30, ge=3, le=1000)
    lookback: int = Field(default=20, ge=3, le=200)
    volume_multiplier: float = Field(default=2.5, ge=1.1, le=20)
    fast_ema: int = Field(default=8, ge=2, le=100)
    slow_ema: int = Field(default=21, ge=5, le=300)
    rsi_pullback_max: float = Field(default=50.0, ge=25, le=65)
    grid_step_percent: float = Field(default=1.5, gt=0, le=10)
    max_grid_levels: int = Field(default=3, ge=1, le=10)
    z_entry: float = Field(default=2.0, ge=1, le=5)
    ce_period: int = Field(default=22, ge=2, le=200)
    ce_multiplier: float = Field(default=3.0, gt=0, le=10)
    zlsma_period: int = Field(default=32, ge=5, le=200)
    lr_period: int = Field(default=11, ge=3, le=200)
    ut_sensitivity: float = Field(default=2.0, gt=0, le=10)
    bb_period: int = Field(default=20, ge=5, le=200)
    bb_std_dev: float = Field(default=2.0, gt=0, le=5)
    rsi_period: int = Field(default=14, ge=2, le=100)
    rsi_oversold: float = Field(default=30.0, ge=5, le=45)
    rsi_overbought: float = Field(default=70.0, ge=55, le=95)
    fast_ma: int = Field(default=20, ge=2, le=200)
    slow_ma: int = Field(default=50, ge=5, le=500)
    aos_period: int = Field(default=50, ge=5, le=200)
    aos_signal: int = Field(default=9, ge=2, le=100)
    atr_period: int = Field(default=14, ge=2, le=500)
    atr_multiplier: float = Field(default=2, gt=0, le=20)
    fee_bps: float = Field(default=10, ge=0, le=1000)
    slippage_bps: float = Field(default=5, ge=0, le=1000)
    initial_cash: float = Field(default=10000, gt=0)
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    walk_forward_split: float | None = Field(default=None, gt=0, lt=1)

    @model_validator(mode="after")
    def valid_request(self):
        if self.start >= self.end or self.fast >= self.slow:
            raise ValueError("Invalid date range or EMA periods")
        if any(a.time >= b.time for a, b in zip(self.candles, self.candles[1:])):
            raise ValueError("Candles must be ordered")
        if self.walk_forward_split is not None:
            selected = [c for c in self.candles if self.start <= c.time <= self.end]
            split = int(len(selected) * self.walk_forward_split)
            if split < 2 or split >= len(selected):
                raise ValueError("Walk-forward split requires candles on both sides")
        return self


def ema(values: list[float], period: int) -> list[float]:
    if len(values) < period:
        return []
    current = sum(values[:period]) / period
    output = [current]
    for price in values[period:]:
        current += 2 / (period + 1) * (price - current)
        output.append(current)
    return output


def atr(candles: list[Candle], period: int) -> float | None:
    if len(candles) < period + 1:
        return None
    ranges = [max(c.high - c.low, abs(c.high - previous.close), abs(c.low - previous.close))
              for previous, c in zip(candles, candles[1:])]
    value = sum(ranges[:period]) / period
    for item in ranges[period:]:
        value = (value * (period - 1) + item) / period
    return value


def atr_series(candles: list[Candle], period: int) -> list[float]:
    if len(candles) < period + 1:
        return []
    ranges = [max(c.high - c.low, abs(c.high - previous.close), abs(c.low - previous.close))
              for previous, c in zip(candles, candles[1:])]
    value = sum(ranges[:period]) / period
    out = [value]
    for item in ranges[period:]:
        value = (value * (period - 1) + item) / period
        out.append(value)
    return out


def heikin_ashi(candles: list[Candle]) -> list[Candle]:
    out: list[Candle] = []
    for i, c in enumerate(candles):
        ha_close = (c.open + c.high + c.low + c.close) / 4
        ha_open = (c.open + c.close) / 2 if i == 0 else (out[i - 1].open + out[i - 1].close) / 2
        ha_high = max(c.high, ha_open, ha_close)
        ha_low = min(c.low, ha_open, ha_close)
        out.append(Candle(time=c.time, open=ha_open, high=ha_high, low=ha_low, close=ha_close, volume=c.volume))
    return out


def lsma(values: list[float], period: int) -> list[float]:
    if len(values) < period or period < 2:
        return []
    out: list[float] = []
    sum_x = (period - 1) * period / 2
    sum_x2 = (period - 1) * period * (2 * period - 1) / 6
    denom = period * sum_x2 - sum_x * sum_x
    for i in range(period - 1, len(values)):
        window = values[i - period + 1:i + 1]
        sum_y = sum(window)
        sum_xy = sum(j * y for j, y in enumerate(window))
        slope = (period * sum_xy - sum_x * sum_y) / denom
        intercept = (sum_y - slope * sum_x) / period
        out.append(intercept + slope * (period - 1))
    return out


def zlsma(values: list[float], period: int) -> list[float]:
    first = lsma(values, period)
    second = lsma(first, period)
    if not second:
        return []
    offset = len(first) - len(second)
    return [2 * first[i + offset] - val for i, val in enumerate(second)]


def chandelier_exit(candles: list[Candle], period: int, multiplier: float) -> list[tuple[int, float, float]]:
    atrs = atr_series(candles, period)
    if not atrs:
        return []
    out: list[tuple[int, float, float]] = []
    prev_long = 0.0
    prev_short = 0.0
    direction = 1
    for i, a in enumerate(atrs):
        idx = i + period
        window = candles[idx - period + 1:idx + 1]
        highest = max(c.high for c in window)
        lowest = min(c.low for c in window)
        dist = a * multiplier
        long_stop = highest - dist
        short_stop = lowest + dist
        if i > 0:
            prev_close = candles[idx - 1].close
            long_stop = max(long_stop, prev_long) if prev_close > prev_long else long_stop
            short_stop = min(short_stop, prev_short) if prev_close < prev_short else short_stop
            close = candles[idx].close
            if close > prev_short:
                direction = 1
            elif close < prev_long:
                direction = -1
        prev_long = long_stop
        prev_short = short_stop
        out.append((direction, long_stop, short_stop))
    return out


def ut_bot(candles: list[Candle], atr_period: int, sensitivity: float) -> list[tuple[float, int]]:
    atrs = atr_series(candles, atr_period)
    if not atrs:
        return []
    out: list[tuple[float, int]] = []
    trail = 0.0
    pos = 1
    for i, a in enumerate(atrs):
        idx = i + atr_period
        src = candles[idx].close
        prev_src = candles[idx - 1].close
        n_loss = sensitivity * a
        prev_trail = trail
        if i == 0:
            trail = src - n_loss
            pos = 1
        elif src > prev_trail and prev_src > prev_trail:
            trail = max(prev_trail, src - n_loss)
        elif src < prev_trail and prev_src < prev_trail:
            trail = min(prev_trail, src + n_loss)
        elif src > prev_trail:
            trail = src - n_loss
        else:
            trail = src + n_loss
        if i > 0:
            if prev_src <= prev_trail and src > prev_trail:
                pos = 1
            elif prev_src >= prev_trail and src < prev_trail:
                pos = -1
        out.append((trail, pos))
    return out


def rsi_series(values: list[float], period: int) -> list[float]:
    if len(values) < period + 1:
        return []
    avg_gain = 0.0
    avg_loss = 0.0
    for i in range(1, period + 1):
        diff = values[i] - values[i - 1]
        if diff >= 0:
            avg_gain += diff
        else:
            avg_loss -= diff
    avg_gain /= period
    avg_loss /= period
    to_rsi = lambda g, l: 100.0 if l == 0 else 100.0 - 100.0 / (1.0 + g / l)
    out = [to_rsi(avg_gain, avg_loss)]
    for i in range(period + 1, len(values)):
        diff = values[i] - values[i - 1]
        gain = diff if diff > 0 else 0.0
        loss = -diff if diff < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        out.append(to_rsi(avg_gain, avg_loss))
    return out


def bollinger_bands(values: list[float], period: int, std_dev: float) -> list[tuple[float, float, float]]:
    if len(values) < period:
        return []
    out: list[tuple[float, float, float]] = []
    for i in range(period - 1, len(values)):
        window = values[i - period + 1:i + 1]
        mean = sum(window) / period
        sd = sqrt(sum((v - mean) ** 2 for v in window) / period)
        out.append((mean, mean + sd * std_dev, mean - sd * std_dev))
    return out


def andean_oscillator(candles: list[Candle], period: int, signal_period: int) -> list[tuple[float, float, float]]:
    if len(candles) < period:
        return []
    alpha = 2 / (period + 1)
    sig_alpha = 2 / (signal_period + 1)
    up1 = candles[0].close
    up2 = up1 * up1
    dn1 = up1
    dn2 = up2
    sig = 0.0
    out: list[tuple[float, float, float]] = []
    for i, candle in enumerate(candles):
        c = candle.close
        o = candle.open
        c2 = c * c
        o2 = o * o
        up1 = max(c, o, up1 - (up1 - c) * alpha)
        up2 = max(c2, o2, up2 - (up2 - c2) * alpha)
        dn1 = min(c, o, dn1 + (c - dn1) * alpha)
        dn2 = min(c2, o2, dn2 + (c2 - dn2) * alpha)
        bull = sqrt(max(0.0, dn2 - dn1 * dn1))
        bear = sqrt(max(0.0, up2 - up1 * up1))
        max_val = max(bull, bear)
        sig = max_val if i == 0 else sig + sig_alpha * (max_val - sig)
        out.append((bull, bear, sig))
    return out


def signal(request: BacktestRequest, candles: list[Candle]) -> tuple[str, float] | None:
    volatility = atr(candles, request.atr_period)
    if not volatility:
        return None
    last = candles[-1]
    side = None
    if request.strategy == "donchian" and len(candles) >= request.period + 1:
        previous = candles[-request.period-1:-1]
        if last.close > max(c.high for c in previous):
            side = "long"
        elif last.close < min(c.low for c in previous):
            side = "short"
    elif request.strategy == "trend" and len(candles) >= request.slow + 1:
        fast = ema([c.close for c in candles], request.fast)
        slow = ema([c.close for c in candles], request.slow)
        if fast[-2] <= slow[-2] and fast[-1] > slow[-1]:
            side = "long"
        elif fast[-2] >= slow[-2] and fast[-1] < slow[-1]:
            side = "short"
    elif request.strategy == "grid" and len(candles) >= request.lookback + 1:
        window = candles[-request.lookback - 1:-1]
        anchor = sum(c.close for c in window) / len(window)
        step = request.grid_step_percent / 100
        max_offset = step * request.max_grid_levels
        deviation = (last.close - anchor) / anchor
        if -max_offset <= deviation <= -step:
            side = "long"
        elif step <= deviation <= max_offset:
            side = "short"
    elif request.strategy == "mean_reversion" and len(candles) >= request.lookback + 1:
        window = candles[-request.lookback - 1:-1]
        mean = sum(c.close for c in window) / len(window)
        variance = sum((c.close - mean) ** 2 for c in window) / len(window)
        std = sqrt(variance)
        if std > 0:
            z = (last.close - mean) / std
            if z <= -request.z_entry:
                side = "long"
            elif z >= request.z_entry:
                side = "short"
    elif request.strategy == "cezlsma":
        ha = heikin_ashi(candles)
        ce = chandelier_exit(ha, request.ce_period, request.ce_multiplier)
        zl = zlsma([c.close for c in ha], request.zlsma_period)
        if len(ce) >= 2 and len(zl) >= 2:
            bull_flip = ce[-2][0] == -1 and ce[-1][0] == 1 and ha[-1].close > zl[-1]
            bull_cross = ce[-1][0] == 1 and ha[-2].close <= zl[-2] and ha[-1].close > zl[-1]
            if bull_flip or bull_cross:
                stop = min(ce[-1][1], last.close - volatility * request.atr_multiplier)
                return ("long", stop) if 0 < stop < last.close else None
            bear_flip = ce[-2][0] == 1 and ce[-1][0] == -1 and ha[-1].close < zl[-1]
            bear_cross = ce[-1][0] == -1 and ha[-2].close >= zl[-2] and ha[-1].close < zl[-1]
            if bear_flip or bear_cross:
                stop = max(ce[-1][2], last.close + volatility * request.atr_multiplier)
                return ("short", stop) if stop > last.close else None
        return None
    elif request.strategy == "lrcutb":
        lr_close = lsma([c.close for c in candles], request.lr_period)
        lr_open = lsma([c.open for c in candles], request.lr_period)
        ut = ut_bot(candles, request.atr_period, request.ut_sensitivity)
        if len(lr_close) >= 1 and len(lr_open) >= 1 and len(ut) >= 2:
            if ut[-2][1] == -1 and ut[-1][1] == 1 and lr_close[-1] > lr_open[-1]:
                stop = min(ut[-1][0], last.close - volatility * request.atr_multiplier)
                return ("long", stop) if 0 < stop < last.close else None
            if ut[-2][1] == 1 and ut[-1][1] == -1 and lr_close[-1] < lr_open[-1]:
                stop = max(ut[-1][0], last.close + volatility * request.atr_multiplier)
                return ("short", stop) if stop > last.close else None
        return None
    elif request.strategy == "bbrsi":
        closes = [c.close for c in candles]
        bb = bollinger_bands(closes, request.bb_period, request.bb_std_dev)
        r = rsi_series(closes, request.rsi_period)
        if bb and r:
            if last.close <= bb[-1][2] and r[-1] <= request.rsi_oversold:
                side = "long"
            elif last.close >= bb[-1][1] and r[-1] >= request.rsi_overbought:
                side = "short"
    elif request.strategy == "two_ma_aos":
        closes = [c.close for c in candles]
        fast_m = ema(closes, request.fast_ma)
        slow_m = ema(closes, request.slow_ma)
        aos = andean_oscillator(candles, request.aos_period, request.aos_signal)
        if len(fast_m) >= 2 and len(slow_m) >= 2 and len(aos) >= 2:
            aos_bull_cross = aos[-2][0] <= aos[-2][1] and aos[-1][0] > aos[-1][1]
            ma_bull_cross = fast_m[-2] <= slow_m[-2] and fast_m[-1] > slow_m[-1]
            aos_bear_cross = aos[-2][1] <= aos[-2][0] and aos[-1][1] > aos[-1][0]
            ma_bear_cross = fast_m[-2] >= slow_m[-2] and fast_m[-1] < slow_m[-1]
            if (fast_m[-1] > slow_m[-1] and aos_bull_cross) or (aos[-1][0] > aos[-1][1] and ma_bull_cross):
                side = "long"
            elif (fast_m[-1] < slow_m[-1] and aos_bear_cross) or (aos[-1][1] > aos[-1][0] and ma_bear_cross):
                side = "short"
    elif request.strategy == "meme_momentum" and len(candles) >= request.lookback + 1:
        previous = candles[-request.lookback - 1:-1]
        avg_vol = sum(c.volume for c in previous) / len(previous)
        prev_high = max(c.high for c in previous)
        if avg_vol > 0 and last.volume >= avg_vol * request.volume_multiplier and last.close > prev_high:
            side = "long"
    elif request.strategy == "meme_sniper_pullback" and len(candles) >= request.slow_ema + 2:
        closes = [c.close for c in candles]
        fast_e = ema(closes, request.fast_ema)
        slow_e = ema(closes, request.slow_ema)
        r = rsi_series(closes, request.rsi_period)
        if len(fast_e) >= 2 and len(slow_e) >= 2 and len(r) >= 2:
            if fast_e[-1] > slow_e[-1] and r[-2] <= request.rsi_pullback_max and last.close > last.open and last.close > fast_e[-1]:
                side = "long"
    if side:
        stop = last.close + (-1 if side == "long" else 1) * volatility * request.atr_multiplier
        if stop > 0:
            return side, stop
    return None


@app.post("/backtest")
def backtest(request: BacktestRequest) -> dict:
    candles = request.candles
    cash = request.initial_cash
    quantity = 0.0
    entry = 0.0
    stop = 0.0
    side = ""
    pending = None
    trades = []
    curve = []
    for index, candle in enumerate(candles):
        if not request.start <= candle.time <= request.end:
            continue
        if pending:
            side, stop = pending
            entry = candle.open * (1 + (1 if side == "long" else -1) * request.slippage_bps / 10000)
            distance = abs(entry - stop)
            if distance > 0:
                quantity = min(request.initial_cash * .01 / distance, max(0, cash) / entry)
                cash -= quantity * entry * (1 if side == "long" else -1)
                cash -= quantity * entry * request.fee_bps / 10000
                if quantity:
                    trades.append({"time": candle.time, "side": side, "entry": entry, "stop": stop})
            pending = None
        if quantity:
            hit = candle.low <= stop if side == "long" else candle.high >= stop
            if hit:
                quote = min(candle.open, stop) if side == "long" else max(candle.open, stop)
                fill = quote * (1 + (-1 if side == "long" else 1) * request.slippage_bps / 10000)
                cash += quantity * fill * (1 if side == "long" else -1)
                cash -= quantity * fill * request.fee_bps / 10000
                trades[-1]["exit"] = fill
                trades[-1]["pnl"] = quantity * (fill - entry) * (1 if side == "long" else -1)
                quantity = 0.0
        if not quantity:
            found = signal(request, candles[:index + 1])
            if found and index + 1 < len(candles) and candles[index + 1].time <= request.end:
                pending = found
        curve.append({"time": candle.time, "equity": cash + quantity * candle.close * (1 if side == "long" else -1)})
    peak = request.initial_cash
    drawdown = 0.0
    for point in curve:
        peak = max(peak, point["equity"])
        drawdown = max(drawdown, (peak - point["equity"]) / peak)
    returns = [current["equity"] / previous["equity"] - 1
               for previous, current in zip(curve, curve[1:]) if previous["equity"] > 0]
    mean_return = sum(returns) / len(returns) if returns else 0
    variance = sum((item - mean_return) ** 2 for item in returns) / (len(returns) - 1) if len(returns) > 1 else 0
    closed = [trade for trade in trades if "pnl" in trade]
    gains = [trade["pnl"] for trade in closed if trade["pnl"] > 0]
    losses = [trade["pnl"] for trade in closed if trade["pnl"] < 0]
    result = {"trades": trades, "equity_curve": curve, "metrics": {
        "max_drawdown": drawdown,
        "win_rate": len(gains) / len(closed) if closed else 0,
        "profit_factor": sum(gains) / abs(sum(losses)) if losses else None,
        "trade_count": len(closed),
        "sharpe": mean_return / sqrt(variance) * sqrt(len(returns)) if variance else 0,
    }}
    if request.walk_forward_split is not None:
        selected = [c.time for c in candles if request.start <= c.time <= request.end]
        split = int(len(selected) * request.walk_forward_split)
        base = request.model_copy(update={"walk_forward_split": None})
        train = backtest(base.model_copy(update={"end": selected[split - 1]}))
        test = backtest(base.model_copy(update={"start": selected[split]}))
        result["walk_forward"] = {"train": train["metrics"], "test": test["metrics"],
                                  "test_start": selected[split]}
    return result
