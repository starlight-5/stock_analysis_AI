"""2단계: 피처(미래 정보 없음·주봉 창), 워크포워드 purge, 모델 출력, ONNX 내보내기."""
import numpy as np
import pandas as pd
import pytest

from stockml import config, export, features, splits

torch = pytest.importorskip("torch")
from stockml import models  # noqa: E402


def _two_series():
    a = export.synthetic_series(1, n=900)        # 2023-01 ~ 2026 중반
    b = export.synthetic_series(3, n=900, is_etf=True)
    b["label"] = 1.0
    return pd.concat([a, b], ignore_index=True)


def test_features_do_not_look_ahead():
    g = export.synthetic_series(1)
    fs = features.build(g)
    t = int(np.flatnonzero(fs.valid)[-40])
    g2 = g.copy()
    later = g2.index > t
    for c in ("adj_open", "adj_high", "adj_low", "adj_close"):
        g2.loc[later, c] *= 1.5            # t 이후 가격만 바꾼다
    g2.loc[later, "adj_volume"] *= 3
    from stockml import indicators
    g2 = indicators.add_indicators(g2)
    fs2 = features.build(g2)
    norm = features.Norm.fit(fs, fs.sample_index)
    w1 = features.windows(fs, np.array([t]), norm)
    w2 = features.windows(fs2, np.array([t]), norm)
    for x1, x2 in zip(w1, w2):
        np.testing.assert_array_equal(x1, x2)
    np.testing.assert_array_equal(features.tabular(fs, np.array([t])), features.tabular(fs2, np.array([t])))


def test_weekly_window_uses_completed_weeks_and_today():
    g = export.synthetic_series(2)
    fs = features.build(g)
    t = int(np.flatnonzero(fs.valid)[-1])
    wi = fs.widx[t]
    assert wi[-1] == t
    keys = features.week_keys(g["date"])
    # 앞 칸들은 서로 다른 주의 마지막 거래일, 오늘의 주보다 앞
    prev = wi[:-1]
    assert len(set(keys[prev])) == len(prev)
    assert all(keys[i] < keys[t] for i in prev)
    for i in prev:
        assert i + 1 < len(keys) and keys[i + 1] != keys[i]     # 그 주의 마지막 날
    # 부분 주 수익률 = 오늘 종가 / 직전 주 마지막 종가
    c = g["adj_close"].to_numpy()
    assert fs.W[t, features.WEEKLY.index("w_ret")] == pytest.approx(np.log(c[t] / c[prev[-1]]), rel=1e-5)


def test_walk_forward_purge_and_embargo():
    ds = _two_series()
    fs = features.build(ds)
    days = np.unique(fs.date)
    p = config.SplitParams(first_test_year=2025, val_years=0, purge_days=10, embargo_days=5)
    for f in splits.walk_forward(fs.date, fs.sample_index, p):
        tr_max = fs.date[f.train].max()
        te_min = fs.date[f.test].min()
        gap = np.searchsorted(days, te_min) - np.searchsorted(days, tr_max)
        assert gap > p.purge_days + p.embargo_days
        assert not set(f.train) & set(f.test)
        assert len(f.train) and len(f.test)
    p2 = config.SplitParams(first_test_year=2026, val_years=1, purge_days=10, embargo_days=5)
    f = splits.walk_forward(fs.date, fs.sample_index, p2)[0]
    assert len(f.train) and len(f.val)
    gap = np.searchsorted(days, fs.date[f.val].min()) - np.searchsorted(days, fs.date[f.train].max())
    assert gap > 15


@pytest.mark.parametrize("kind", ["fcn_single", "fcn_multi"])
def test_model_outputs_probabilities(kind):
    m = models.MODELS[kind](len(features.DAILY), len(features.WEEKLY), len(features.STATIC)).eval()
    p = m(torch.randn(4, 60, len(features.DAILY)), torch.randn(4, 52, len(features.WEEKLY)),
          torch.randn(4, len(features.STATIC)))
    assert p.shape == (4, 3)
    np.testing.assert_allclose(p.sum(1).detach().numpy(), 1.0, atol=1e-6)


def test_onnx_export_matches_torch_and_golden_shape(tmp_path):
    pytest.importorskip("onnxruntime")
    torch.manual_seed(0)
    m = models.MultiFCN(len(features.DAILY), len(features.WEEKLY), len(features.STATIC)).eval()
    g = export.synthetic_series(1)
    fs = features.build(g)
    norm = features.Norm.fit(fs, fs.sample_index)
    path = tmp_path / "m.onnx"
    export.export_onnx(m, path)
    gold = export.golden(m, norm, path, last_k=3)
    assert gold["tolerance"] == {"features": 1e-6, "probs": 1e-4}
    for c in gold["cases"]:
        assert c["expected"]["max_abs_diff_onnx_vs_torch"] < 1e-5
        assert len(c["expected"]["probs"]) == 3
        n = len(c["input"]["date"])
        assert all(len(v) == n for v in c["expected"]["daily_features"].values())
    assert gold["cases"][2]["expected"]["static_features"]["has_fund"][-1] == 0.0   # ETF


def test_norm_json_roundtrip():
    fs = features.build(export.synthetic_series(2))
    n = features.Norm.fit(fs, fs.sample_index)
    n2 = features.Norm.from_json(export.norm_json(n, "fcn_multi"))
    np.testing.assert_array_equal(n.d_std, n2.d_std)
    np.testing.assert_array_equal(n.s_mean, n2.s_mean)


# ── m2: 실적 발표일·시장 국면 ─────────────────────────────────────────
def test_earnings_react_date_after_close_moves_to_next_trading_day():
    from stockml.collect import earnings
    cal = pd.DatetimeIndex(["2026-10-30", "2026-11-02", "2026-11-03"])
    ev = pd.DataFrame({"ticker": ["A", "B", "C"],
                       "filing_date": pd.to_datetime(["2026-11-02", "2026-11-02", "2026-10-31"]),
                       "accepted": pd.to_datetime(["2026-11-02 16:30", "2026-11-02 06:30", "2026-10-31 10:00"])})
    r = earnings.react_dates(ev, cal).set_index("ticker")["react_date"]
    assert r["A"] == pd.Timestamp("2026-11-03")   # 장 마감 후 → 다음 거래일
    assert r["B"] == pd.Timestamp("2026-11-02")   # 장 전 → 그날
    assert r["C"] == pd.Timestamp("2026-11-02")   # 토요일 접수 → 다음 거래일


def test_earnings_utc_accept_time_converted_to_eastern():
    from stockml.collect import earnings
    sub = {"filings": {"form": ["8-K", "8-K", "10-Q"], "items": ["2.02,9.01", "5.02", "2.02"],
                       "filingDate": ["2026-07-30"] * 3,
                       "acceptanceDateTime": ["2026-07-30T20:30:28.000Z"] * 3}}
    e = earnings.events_from_submissions("AAPL", sub)
    assert len(e) == 1
    assert e["accepted"].iat[0] == pd.Timestamp("2026-07-30 16:30:28")   # EDT = UTC−4


def test_earnings_features_since_next_soon():
    d = pd.bdate_range("2026-01-01", periods=200).to_numpy()
    react = d[[10, 73, 136]]                    # 63거래일 간격 (약 91 달력일)
    f = features.earnings_features(d, react)
    assert np.isnan(f[5, 0]) and f[5, 3] == 0   # 첫 발표 전 → 없음
    assert f[10, 0] == 0 and f[15, 0] == pytest.approx(5 / 63)
    assert np.isnan(f[20, 1])                   # 반응일 1개 → 간격 모름
    gap = (pd.Timestamp(d[73]) - pd.Timestamp(d[10])).days
    age = (pd.Timestamp(d[130]) - pd.Timestamp(d[73])).days
    assert f[130, 1] * 91 == pytest.approx(gap - age)
    assert f[130, 2] == (1.0 if gap - age <= 14 else 0.0)
    assert f[100, 2] == 0.0


def test_market_features_do_not_look_ahead():
    cal = export.synthetic_calendar(n=400)
    spy = export.synthetic_series(100, is_etf=True, ticker="SPY", calendar=cal)
    g = export.synthetic_series(1, calendar=cal)
    fs = features.build(pd.concat([spy, g], ignore_index=True))
    rows = np.flatnonzero(fs.ticker == "SYN1")
    t = rows[300]
    spy2 = spy.copy()
    spy2.loc[spy2.index > 300, "adj_close"] *= 0.7     # t 이후 SPY 만 바꾼다
    fs2 = features.build(pd.concat([spy2, g], ignore_index=True))
    np.testing.assert_array_equal(fs.S[t], fs2.S[t])
    assert np.isfinite(fs.S[t, features.STATIC.index("spy_ma200")])
    assert len(features.STATIC) == 16
