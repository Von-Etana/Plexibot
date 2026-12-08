import unittest
import json
import subprocess
from pathlib import Path
from fastapi.testclient import TestClient
from main import app, BacktestRequest, signal


class ServiceTest(unittest.TestCase):
    def test_health(self):
        self.assertEqual(TestClient(app).get("/health").json(), {"service": "research", "status": "up"})

    def test_backtest_uses_next_open_and_matches_typescript_signals(self):
        root = Path(__file__).resolve().parents[2]
        candles = [dict(time=i * 60000, open=p, high=p + .5, low=p - .5, close=p, volume=10)
                   for i, p in enumerate([100, 101, 102, 106, 108, 114, 116, 117, 118])]
        request = dict(strategy="donchian", candles=candles, period=3, atr_period=2,
                       atr_multiplier=2, start=0, end=480000)
        result = TestClient(app).post("/backtest", json=request)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["trades"][0]["time"], 240000)
        self.assertEqual(result.json()["equity_curve"][3]["equity"], 10000)
        split_result = TestClient(app).post("/backtest", json={**request, "walk_forward_split": .5})
        self.assertEqual(split_result.status_code, 200)
        self.assertEqual(split_result.json()["walk_forward"]["test_start"], 240000)
        self.assertIn("sharpe", split_result.json()["walk_forward"]["test"])
        model = BacktestRequest.model_validate(request)
        python_signals = [signal(model, model.candles[:i + 1]) for i in range(len(candles))]
        code = """import {donchian} from './packages/strategies/src/index.ts';
const candles=JSON.parse(process.argv[1]);
const result=candles.map((_,i)=>{const signals=donchian.evaluate({botId:'b',strategyId:'donchian',symbol:'BTC/USD',timeframe:'1m',candles:candles.slice(0,i+1),params:{period:3,atrPeriod:2,atrMultiplier:2}});return signals[0]?[signals[0].side,signals[0].stop]:null});
console.log(JSON.stringify(result));"""
        process = subprocess.run(["node", "--import", "tsx", "--input-type=module", "-e", code, json.dumps(candles)],
                                 cwd=root, capture_output=True, text=True, check=True)
        typescript_signals = json.loads(process.stdout)
        for left, right in zip(python_signals, typescript_signals):
            if left is None:
                self.assertIsNone(right)
            else:
                self.assertEqual(left[0], right[0])
                self.assertAlmostEqual(left[1], right[1], places=8)

        trend_candles = [dict(time=i, open=p, high=p + 1, low=p - 1, close=p, volume=1)
                         for i, p in enumerate([20] * 30 + [30])]
        trend_request = BacktestRequest.model_validate(dict(strategy="trend", candles=trend_candles,
                                                            fast=10, slow=30, start=0, end=30))
        trend_python = signal(trend_request, trend_request.candles)
        trend_code = """import {trend} from './packages/strategies/src/index.ts';
const candles=JSON.parse(process.argv[1]); console.log(JSON.stringify(trend.evaluate({botId:'b',strategyId:'trend',symbol:'BTC/USD',timeframe:'1m',candles,params:trend.defaultParams})[0]));"""
        trend_process = subprocess.run(["node", "--import", "tsx", "--input-type=module", "-e", trend_code, json.dumps(trend_candles)],
                                       cwd=root, capture_output=True, text=True, check=True)
        trend_typescript = json.loads(trend_process.stdout)
        self.assertEqual(trend_python[0], trend_typescript["side"])
        self.assertAlmostEqual(trend_python[1], trend_typescript["stop"], places=8)

    def test_geraked_top4_typescript_python_parity(self):
        root = Path(__file__).resolve().parents[2]
        down = [160.0 - i * 1.5 for i in range(30)]
        up = [115.0 + i * 2.4 for i in range(30)]
        closes = down + up
        candles = []
        for i, c in enumerate(closes):
            o = closes[i - 1] if i > 0 else c
            candles.append(dict(time=i * 60000, open=o, high=max(o, c) + 1.2, low=min(o, c) - 1.2, close=c, volume=100))

        cases = [
            ("cezlsma", "cezlsma", dict(ce_period=8, ce_multiplier=1.5, zlsma_period=8, atr_period=8, atr_multiplier=2),
             dict(cePeriod=8, ceMultiplier=1.5, zlsmaPeriod=8, atrPeriod=8, atrMultiplier=2)),
            ("lrcutb", "lrcutb", dict(lr_period=6, ut_sensitivity=1.2, atr_period=6, atr_multiplier=2),
             dict(lrPeriod=6, utSensitivity=1.2, atrPeriod=6, atrMultiplier=2)),
            ("two_ma_aos", "twoMaAos", dict(fast_ma=5, slow_ma=15, aos_period=10, aos_signal=5, atr_period=8, atr_multiplier=2),
             dict(fastMa=5, slowMa=15, aosPeriod=10, aosSignal=5, atrPeriod=8, atrMultiplier=2)),
        ]
        for py_name, ts_export, py_params, ts_params in cases:
            req = BacktestRequest.model_validate(dict(strategy=py_name, candles=candles, start=0, end=len(candles) * 60000, **py_params))
            py_sigs = [signal(req, req.candles[:i + 1]) for i in range(len(candles))]
            code = f"""import {{{ts_export}}} from './packages/strategies/src/index.ts';
const candles=JSON.parse(process.argv[1]);
const params={json.dumps(ts_params)};
const out=candles.map((_,i)=>{{const s={ts_export}.evaluate({{botId:'b',strategyId:'{py_name}',symbol:'BTC/USD',timeframe:'1h',candles:candles.slice(0,i+1),params}});return s[0]?[s[0].side,s[0].stop]:null}});
console.log(JSON.stringify(out));"""
            proc = subprocess.run(["node", "--import", "tsx", "--input-type=module", "-e", code, json.dumps(candles)],
                                  cwd=root, capture_output=True, text=True, check=True)
            ts_sigs = json.loads(proc.stdout)
            self.assertTrue(any(s is not None for s in py_sigs), f"{py_name} should fire")
            for left, right in zip(py_sigs, ts_sigs):
                if left is None:
                    self.assertIsNone(right)
                else:
                    self.assertEqual(left[0], right[0])
                    self.assertAlmostEqual(left[1], right[1], places=6)

    def test_solana_meme_typescript_python_parity(self):
        root = Path(__file__).resolve().parents[2]
        candles = [
            dict(time=i * 60000, open=1.0, high=1.05, low=0.95, close=1.0, volume=1000)
            for i in range(12)
        ] + [
            dict(time=12 * 60000, open=1.01, high=1.16, low=1.0, close=1.14, volume=4500)
        ]
        req = BacktestRequest.model_validate(
            dict(strategy="meme_momentum", candles=candles, lookback=12, volume_multiplier=2.5,
                 atr_period=10, atr_multiplier=2, start=0, end=13 * 60000)
        )
        py_sig = signal(req, req.candles)
        code = """import {memeMomentum} from './packages/strategies/src/index.ts';
const candles=JSON.parse(process.argv[1]);
console.log(JSON.stringify(memeMomentum.evaluate({botId:'b',strategyId:'meme_momentum',symbol:'BONK/SOL',timeframe:'1m',candles,params:memeMomentum.defaultParams})[0]));"""
        proc = subprocess.run(["node", "--import", "tsx", "--input-type=module", "-e", code, json.dumps(candles)],
                              cwd=root, capture_output=True, text=True, check=True)
        ts_sig = json.loads(proc.stdout)
        self.assertIsNotNone(py_sig)
        self.assertEqual(py_sig[0], ts_sig["side"])
        self.assertAlmostEqual(py_sig[1], ts_sig["stop"], places=8)
