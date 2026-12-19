import json

import numpy as np
import pandas as pd

from stockml import dataset


def synthetic_prices(tickers=("SPY", "AAPL"), n=120, seed=1):
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2024-01-01", periods=n)
    rows = []
    for t in tickers:
        c = 100 * np.exp(np.cumsum(rng.normal(0, 0.01, n)))
        h = c * 1.01
        l = c * 0.99
        o = c * (1 + rng.normal(0, 0.002, n)).clip(0.99, 1.01)
        for i, d in enumerate(dates):
            rows.append(dict(ticker=t, date=d, open=o[i], high=h[i], low=l[i], close=c[i], volume=1000,
                             adj_open=o[i], adj_high=h[i], adj_low=l[i], adj_close=c[i], adj_volume=1000,
                             div_cash=0.0, split_factor=1.0))
    return pd.DataFrame(rows)


def test_merge_macro_uses_only_previous_day():
    df = pd.DataFrame({"ticker": "A", "date": pd.to_datetime(["2024-01-02", "2024-01-03"])})
    macro = pd.DataFrame({"date": pd.to_datetime(["2024-01-01", "2024-01-02", "2024-01-03"]),
                          "vix": [10.0, 20.0, 30.0]})
    out = dataset.merge_macro(df, macro)
    assert out["vix"].tolist() == [10.0, 20.0]


def test_build_and_save(tmp_path):
    prices = synthetic_prices()
    macro = pd.DataFrame({"date": pd.bdate_range("2023-12-01", periods=200), "us10y": 4.0, "vix": 15.0})
    ds, missing = dataset.build(prices, macro)
    assert len(ds) == len(prices) and missing.empty
    for col in ("rsi", "atr", "adx", "obv", "label", "vix", "q_big_move"):
        assert col in ds
    # 라벨은 마지막 10일엔 없어야 한다
    last = ds[ds["ticker"] == "AAPL"].tail(10)
    assert last["label"].isna().all()
    assert set(ds["label"].dropna().unique()) <= {-1.0, 0.0, 1.0}

    m = dataset.save(ds, missing, tmp_path, version="vtest")
    tag = m["tag"]
    assert tag.startswith("vtest_2024-")
    assert (tmp_path / f"dataset_{tag}.parquet").exists()
    assert (tmp_path / f"quality_report_{tag}.html").exists()
    saved = json.loads((tmp_path / f"manifest_{tag}.json").read_text(encoding="utf-8"))
    assert saved["sha256"] and saved["params"]["labels"]["horizon"] == 10
    back = pd.read_parquet(tmp_path / f"dataset_{tag}.parquet")
    pd.testing.assert_frame_equal(back, ds)
