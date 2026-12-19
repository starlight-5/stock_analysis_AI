import pandas as pd

from stockml import quality


def frame():
    dates = pd.bdate_range("2024-01-01", periods=6)
    rows = []
    for t in ("SPY", "AAA"):
        for i, d in enumerate(dates):
            rows.append(dict(ticker=t, date=d, adj_open=100.0, adj_high=101.0, adj_low=99.0,
                             adj_close=100.0, volume=1000))
    df = pd.DataFrame(rows)
    a = df["ticker"] == "AAA"
    df.loc[a & (df["date"] == dates[2]), ["adj_close", "adj_high"]] = [150.0, 151.0]  # +50%
    df.loc[a & (df["date"] == dates[3]), "volume"] = 0
    df.loc[a & (df["date"] == dates[4]), "adj_high"] = 98.0  # 고가 < 저가
    df = df[~(a & (df["date"] == dates[1]))]  # 날짜 누락
    return df.reset_index(drop=True), dates


def test_flags_and_missing(tmp_path):
    df, dates = frame()
    f = quality.flag_rows(df, 0.40)
    aaa = f[f["ticker"] == "AAA"].set_index("date")
    assert aaa.loc[dates[2], "q_big_move"]
    assert not aaa.loc[dates[3], "q_big_move"]  # 150 → 100 은 −33% 라 표시 안 됨
    assert aaa.loc[dates[3], "q_zero_volume"]
    assert aaa.loc[dates[4], "q_bad_ohlc"]
    assert not f[f["ticker"] == "SPY"][quality.FLAG_COLS].any().any()

    miss = quality.missing_dates(df, "SPY")
    assert miss.values.tolist() == [["AAA", dates[1]]]

    rep = quality.write_report(f, miss, tmp_path, "v_test", expected_tickers=["SPY", "AAA", "BBB"])
    assert rep["tickers_not_collected"] == ["BBB"]
    assert rep["totals"]["missing_dates"] == 1
    assert (tmp_path / "quality_report_v_test.html").exists()
