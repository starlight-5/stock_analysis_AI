"""FRED 거시 지표: 10년물 금리(DGS10), VIX(VIXCLS).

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


def collect(start: str = config.HISTORY_START, session: requests.Session | None = None) -> pd.DataFrame:
    key = config.require_env("FRED_API_KEY")
    cols = {name: fetch_series(sid, key, start, session) for sid, name in SERIES.items()}
    df = pd.DataFrame(cols).sort_index().rename_axis("date").reset_index()
    df.to_parquet(config.raw_dir("fred") / "macro.parquet", index=False)
    print(f"FRED {list(SERIES)}: {len(df)}행 {df['date'].min().date()} ~ {df['date'].max().date()}")
    return df


def load() -> pd.DataFrame:
    return pd.read_parquet(config.raw_dir("fred") / "macro.parquet")
