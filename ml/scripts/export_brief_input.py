"""토론 공통 자료(fact brief)의 입력을 한 종목·하루 기준으로 JSON 으로 내보낸다 (4단계 로컬 실행용).

5단계에서는 같은 입력을 Supabase 에서 읽는다. 여기서는 1단계 데이터셋(Tiingo, 개인 내부 사용)에서 꺼내므로
결과 파일은 data/briefs/ 아래(커밋 안 함)에 둔다.

    python ml/scripts/export_brief_input.py --ticker AAPL [--date 2026-12-18] [--days 400]
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from stockml import config, dataset  # noqa: E402
from stockml.collect import earnings  # noqa: E402


def _num(x) -> float | None:
    if x is None:
        return None
    x = float(x)
    return None if math.isnan(x) or math.isinf(x) else x


def _col(df: pd.DataFrame, c: str) -> list[float | None]:
    return [_num(v) for v in df[c].tolist()]


def export(ticker: str, date: str | None, days: int) -> Path:
    ds = dataset.load_latest()
    ev = earnings.load()
    t = ticker.upper()
    g = ds[ds["ticker"] == t].sort_values("date")
    if g.empty:
        raise SystemExit(f"{t} 가 데이터셋에 없습니다")
    end = pd.Timestamp(date) if date else g["date"].max()
    g = g[g["date"] <= end].tail(days)
    spy = ds[(ds["ticker"] == "SPY") & (ds["date"] <= end)].sort_values("date").tail(days + 260)
    last = g.iloc[-1]
    react = sorted(ev.loc[ev["ticker"] == t, "react_date"].dt.strftime("%Y-%m-%d").unique().tolist())
    out = {
        "ticker": t,
        "as_of": last["date"].strftime("%Y-%m-%d"),
        "series": {
            "date": g["date"].dt.strftime("%Y-%m-%d").tolist(),
            "open": _col(g, "adj_open"), "high": _col(g, "adj_high"), "low": _col(g, "adj_low"),
            "close": _col(g, "adj_close"), "volume": _col(g, "adj_volume"),
            "vix": _col(g, "vix"), "us10y": _col(g, "us10y"),
            "per": _col(g, "per"), "roe": _col(g, "roe"), "ps": _col(g, "ps"),
            "is_etf": bool(last["is_etf"]),
            "earnings_react_dates": [d for d in react if d <= last["date"].strftime("%Y-%m-%d")],
        },
        "market": {
            "date": spy["date"].dt.strftime("%Y-%m-%d").tolist(),
            "close": _col(spy, "adj_close"), "vix": _col(spy, "vix"),
        },
        "fundamentals": {k: _num(last[k]) for k in ["revenue_ttm", "ni_ttm", "eps_ttm", "market_cap"]},
    }
    d = config.data_dir() / "briefs"
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"input_{t}_{out['as_of']}.json"
    path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return path


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--ticker", required=True)
    ap.add_argument("--date")
    ap.add_argument("--days", type=int, default=400)
    a = ap.parse_args()
    print(export(a.ticker, a.date, a.days))
