"""FRED 거시 지표: 10년물 금리(DGS10), VIX(VIXCLS) — 모델 입력.
context(): 기준금리·물가·고용 최신 값과 최근 발표일 — 토론 자료 전용 (모델 입력 아님).

FRED 값은 보통 다음 영업일에 올라온다. 그래서 가격과 합칠 때 t일에는 t일 '이전' 날짜의 값만 쓴다
(dataset.merge_macro, allow_exact_matches=False). 매일 예측(장 마감 직후)도 같은 규칙을 따른다.
"""
from __future__ import annotations

import pandas as pd
import requests

from .. import config

URL = "https://api.stlouisfed.org/fred/series/observations"
SERIES = {"DGS10": "us10y", "VIXCLS": "vix"}


def fetch_series(series_id: str, api_key: str, start: str,
                 session: requests.Session | None = None) -> pd.Series:
    s = session or requests.Session()
    r = s.get(URL, params={"series_id": series_id, "api_key": api_key, "file_type": "json",
                           "observation_start": start}, timeout=60)
    r.raise_for_status()
    obs = r.json()["observations"]
    df = pd.DataFrame(obs)[["date", "value"]]
    df["date"] = pd.to_datetime(df["date"])
    df["value"] = pd.to_numeric(df["value"].replace(".", None), errors="coerce")  # '.' = 휴장/결측
    return df.dropna().set_index("date")["value"]


def release_dates(release_id: int, api_key: str, n: int = 2,
                  session: requests.Session | None = None) -> list[str]:
    """최근 발표일 n개 (최신 먼저). FRED 는 앞으로의 발표 예정일을 주지 않는다."""
    s = session or requests.Session()
    r = s.get("https://api.stlouisfed.org/fred/release/dates",
              params={"release_id": release_id, "api_key": api_key, "file_type": "json",
                      "sort_order": "desc", "limit": n}, timeout=60)
    r.raise_for_status()
    return [d["date"] for d in r.json().get("release_dates", [])]


def _yoy(x: pd.Series) -> tuple[float, str]:
    last = x.index[-1]
    prev = x.get(last - pd.DateOffset(years=1))
    return (float(x.iloc[-1] / prev * 100 - 100) if prev else float("nan")), last.strftime("%Y-%m")


def context(session: requests.Session | None = None) -> dict:
    """토론 자료용 금리·물가·고용 요약. 값이 없으면 그 항목을 빼고 돌려준다."""
    key = config.require_env("FRED_API_KEY")
    s = session or requests.Session()
    start = (pd.Timestamp.today() - pd.DateOffset(years=4)).strftime("%Y-%m-%d")
    out: dict = {}
    up = fetch_series("DFEDTARU", key, start, s)
    lo = fetch_series("DFEDTARL", key, start, s)
    if len(up) and len(lo):
        ch = up.diff()
        moves = ch[ch.fillna(0) != 0]
        out["fed"] = {"upper": float(up.iloc[-1]), "lower": float(lo.iloc[-1]), "asOf": up.index[-1].strftime("%Y-%m-%d")}
        if len(moves):
            out["fed"]["lastChange"] = {"date": moves.index[-1].strftime("%Y-%m-%d"), "delta": round(float(moves.iloc[-1]), 2)}
    for sid, name in (("CPIAUCSL", "cpi"), ("CPILFESL", "coreCpi")):
        x = fetch_series(sid, key, start, s)
        if len(x) > 12:
            v, m = _yoy(x)
            out[name] = {"yoy": round(v, 2), "month": m}
    u = fetch_series("UNRATE", key, start, s)
    if len(u) > 1:
        out["unrate"] = {"value": float(u.iloc[-1]), "prev": float(u.iloc[-2]), "month": u.index[-1].strftime("%Y-%m")}
    pay = fetch_series("PAYEMS", key, start, s)
    if len(pay) > 1:
        out["payrolls"] = {"change": round(float(pay.iloc[-1] - pay.iloc[-2])), "month": pay.index[-1].strftime("%Y-%m")}
    out["releases"] = {"cpi": release_dates(10, key, session=s), "jobs": release_dates(50, key, session=s)}
    return out


def collect(start: str = config.HISTORY_START, session: requests.Session | None = None) -> pd.DataFrame:
    key = config.require_env("FRED_API_KEY")
    cols = {name: fetch_series(sid, key, start, session) for sid, name in SERIES.items()}
    df = pd.DataFrame(cols).sort_index().rename_axis("date").reset_index()
    df.to_parquet(config.raw_dir("fred") / "macro.parquet", index=False)
    print(f"FRED {list(SERIES)}: {len(df)}행 {df['date'].min().date()} ~ {df['date'].max().date()}")
    return df


def load() -> pd.DataFrame:
    return pd.read_parquet(config.raw_dir("fred") / "macro.parquet")
