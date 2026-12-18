"""품질 검사: 문제 행에 플래그를 붙이고 리포트를 만든다. 행은 지우지 않는다 (판단은 2단계에서).

플래그
- q_big_move   : 하루 수익률(수정종가 기준) 절대값 > 40%
- q_zero_volume: 거래량 0
- q_bad_ohlc   : 결측(NaN), 0 이하 가격, 고가 < 저가, 시가·종가가 [저가, 고가] 밖
- 날짜 누락    : 기준 종목(SPY) 거래일 중 그 종목의 첫날~마지막날 사이에 없는 날 (행이 없으므로 별도 표)
"""
from __future__ import annotations

import html
import json
from pathlib import Path

import numpy as np
import pandas as pd

FLAG_COLS = ["q_big_move", "q_zero_volume", "q_bad_ohlc"]


def flag_rows(df: pd.DataFrame, max_abs_ret: float = 0.40) -> pd.DataFrame:
    """여러 종목이 섞인 일봉(ticker, date 정렬)에 플래그 컬럼을 붙인다."""
    out = df.copy()
    ret = out.groupby("ticker", sort=False)["adj_close"].pct_change()
    out["q_big_move"] = ret.abs() > max_abs_ret
    out["q_zero_volume"] = out["volume"].fillna(0) <= 0
    o, h, l, c = (out[x] for x in ("adj_open", "adj_high", "adj_low", "adj_close"))
    eps = 1e-9 * c.abs().fillna(1)  # 반올림 오차 허용
    bad = (
        out[["adj_open", "adj_high", "adj_low", "adj_close"]].isna().any(axis=1)
        | (out[["adj_open", "adj_high", "adj_low", "adj_close"]] <= 0).any(axis=1)
        | (h < l - eps)
        | (o > h + eps) | (o < l - eps)
        | (c > h + eps) | (c < l - eps)
    )
    out["q_bad_ohlc"] = bad
    return out


def missing_dates(df: pd.DataFrame, reference_ticker: str = "SPY") -> pd.DataFrame:
    """기준 종목 거래일 대비 빠진 날짜. 반환: ticker, date."""
    ref = pd.DatetimeIndex(sorted(df.loc[df["ticker"] == reference_ticker, "date"].unique()))
    if len(ref) == 0:
        raise ValueError(f"기준 종목 {reference_ticker} 데이터가 없습니다.")
    rows = []
    for t, g in df.groupby("ticker", sort=False):
        if t == reference_ticker:
            continue
        d = pd.DatetimeIndex(g["date"])
        span = ref[(ref >= d.min()) & (ref <= d.max())]
        for miss in span.difference(d):
            rows.append((t, miss))
    return pd.DataFrame(rows, columns=["ticker", "date"])


def summarize(flagged: pd.DataFrame, missing: pd.DataFrame) -> pd.DataFrame:
    g = flagged.groupby("ticker", sort=True)
    s = pd.DataFrame(
        {
            "rows": g.size(),
            "first_date": g["date"].min().dt.date,
            "last_date": g["date"].max().dt.date,
            **{c: g[c].sum().astype(int) for c in FLAG_COLS},
        }
    )
    s["missing_dates"] = missing.groupby("ticker").size().reindex(s.index).fillna(0).astype(int)
    s["issues"] = s[FLAG_COLS + ["missing_dates"]].sum(axis=1)
    return s.sort_values(["issues", "rows"], ascending=[False, True])


def write_report(
    flagged: pd.DataFrame,
    missing: pd.DataFrame,
    out_dir: Path,
    version_tag: str,
    expected_tickers: list[str] | None = None,
) -> dict:
    """quality_report_{tag}.html 과 .json 을 쓴다. 반환값은 JSON 요약."""
    out_dir.mkdir(parents=True, exist_ok=True)
    summary = summarize(flagged, missing)
    detail = flagged.loc[flagged[FLAG_COLS].any(axis=1), ["ticker", "date", "adj_close", "volume", *FLAG_COLS]]
    absent = sorted(set(expected_tickers or []) - set(flagged["ticker"].unique()))

    totals = {c: int(flagged[c].sum()) for c in FLAG_COLS}
    totals["missing_dates"] = int(len(missing))
    report = {
        "version": version_tag,
        "rows": int(len(flagged)),
        "tickers": int(flagged["ticker"].nunique()),
        "date_min": str(flagged["date"].min().date()),
        "date_max": str(flagged["date"].max().date()),
        "totals": totals,
        "tickers_not_collected": absent,
        "tickers_with_issues": summary.index[summary["issues"] > 0].tolist(),
    }
    (out_dir / f"quality_report_{version_tag}.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    def table(df: pd.DataFrame, limit: int = 500) -> str:
        return df.head(limit).to_html(border=0, classes="t", na_rep="")

    miss_by_ticker = (
        missing.groupby("ticker")["date"].agg(["count", "min", "max"]).sort_values("count", ascending=False)
        if len(missing) else pd.DataFrame()
    )
    body = f"""<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<title>품질 검사 리포트 {html.escape(version_tag)}</title>
<style>body{{font-family:system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;color:#222}}
.t{{border-collapse:collapse;font-size:13px}}.t td,.t th{{padding:3px 8px;border-bottom:1px solid #eee;text-align:right}}
code{{background:#f4f4f4;padding:1px 4px}}</style></head><body>
<h1>품질 검사 리포트 <code>{html.escape(version_tag)}</code></h1>
<p>{report['tickers']}개 종목, {report['rows']:,}행, {report['date_min']} ~ {report['date_max']}</p>
<h2>합계</h2>{pd.Series(totals, name='건수').to_frame().to_html(border=0, classes='t')}
<p>수집되지 않은 종목: {', '.join(absent) if absent else '없음'}</p>
<p>플래그 기준: 하루 수익률 |r| &gt; 40% (수정종가), 거래량 0, OHLC 이상, 기준 종목(SPY) 거래일 대비 날짜 누락.
행은 지우지 않고 표시만 한다.</p>
<h2>종목별</h2>{table(summary)}
<h2>날짜 누락 (종목별)</h2>{table(miss_by_ticker) if len(miss_by_ticker) else '<p>없음</p>'}
<h2>플래그된 행 (최대 500행)</h2>{table(detail) if len(detail) else '<p>없음</p>'}
</body></html>"""
    (out_dir / f"quality_report_{version_tag}.html").write_text(body, encoding="utf-8")
    return report


def crosscheck_yfinance(df: pd.DataFrame, tickers: list[str], tol: float = 0.01) -> pd.DataFrame:
    """선택: 10~20종목을 yfinance 수정종가와 대조 (yfinance 는 대조용으로만). 일간 수익률 차이로 비교한다.

    수정 방식(배당 반영 시점)이 달라 가격 수준은 다를 수 있으므로 수익률 차이 > tol 인 날의 비율을 본다.
    """
    import yfinance as yf  # 선택 의존성

    rows = []
    for t in tickers:
        mine = df.loc[df["ticker"] == t].set_index("date")["adj_close"]
        yt = yf.download(t.replace(".", "-"), start=str(mine.index.min().date()),
                         auto_adjust=True, progress=False)
        if yt.empty:
            rows.append((t, np.nan, np.nan, 0))
            continue
        yc = yt["Close"].squeeze()
        yc.index = pd.DatetimeIndex(yc.index).tz_localize(None)
        both = pd.concat([mine.pct_change(), yc.pct_change()], axis=1, join="inner").dropna()
        diff = (both.iloc[:, 0] - both.iloc[:, 1]).abs()
        rows.append((t, float((diff > tol).mean()), float(diff.max()), len(both)))
    return pd.DataFrame(rows, columns=["ticker", "share_days_diff_gt_tol", "max_abs_ret_diff", "days"])
