"""실적 발표일 — SEC EDGAR submissions API 의 8-K Item 2.02 (Results of Operations) 공시.

미국 상장사는 실적 보도자료를 8-K Item 2.02 로 낸다. 접수 시각(acceptanceDateTime, UTC → 미 동부 시간으로 바꿈)이
  - 16:00 전 (장 전·장중) → 그날 주가에 반영
  - 16:00 이후 (장 마감 후) → 다음 거래일에 반영
으로 보고 '반응일(react_date)' 을 만든다. 다음 발표일은 미리 알 수 없으므로 피처에서는 과거 간격으로 추정만 한다.

캐시: raw/earnings/{TICKER}.json (submissions 원본, 오래된 페이지 포함). ETF 는 실적 공시가 없다.
서빙(5단계)에서도 같은 API 를 하루 한 번 받아 같은 규칙으로 쓴다.
"""
from __future__ import annotations

import json
import time

import pandas as pd
import requests

from .. import config
from ..universe import is_etf, to_sec
from .edgar import PREDECESSOR_CIKS, _session, ticker_to_cik

SUBMISSIONS_URL = "https://data.sec.gov/submissions/CIK{cik:010d}.json"
PAGE_URL = "https://data.sec.gov/submissions/{name}"
FIELDS = ("accessionNumber", "filingDate", "acceptanceDateTime", "form", "items")


def _get(url: str, s: requests.Session, sleep_s: float) -> dict:
    r = s.get(url, timeout=30)
    r.raise_for_status()
    time.sleep(sleep_s)
    return r.json()


def fetch_submissions(cik: int, s: requests.Session, sleep_s: float = 0.15) -> dict:
    """최근 공시 + 오래된 페이지를 모두 받아 FIELDS 열만 이어 붙인다."""
    top = _get(SUBMISSIONS_URL.format(cik=cik), s, sleep_s)
    cols = {f: list(top["filings"]["recent"].get(f, [])) for f in FIELDS}
    for page in top["filings"].get("files", []):
        p = _get(PAGE_URL.format(name=page["name"]), s, sleep_s)
        for f in FIELDS:
            cols[f] += list(p.get(f, []))
    return {"cik": cik, "name": top.get("name"), "filings": cols}


def _cached(cache, cik, s, sleep_s) -> dict | None:
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    if cik is None:
        return None
    sub = fetch_submissions(cik, s, sleep_s)
    cache.write_text(json.dumps(sub), encoding="utf-8")
    return sub


def events_from_submissions(ticker: str, sub: dict) -> pd.DataFrame:
    f = pd.DataFrame(sub["filings"])
    if f.empty:
        return pd.DataFrame(columns=["ticker", "filing_date", "accepted", "react_date"])
    m = (f["form"] == "8-K") & f["items"].fillna("").str.split(",").apply(lambda xs: "2.02" in [x.strip() for x in xs])
    e = f.loc[m, ["filingDate", "acceptanceDateTime"]].copy()
    # acceptanceDateTime 은 UTC (예: AAPL 16:30 ET 발표 → 21:30Z). 미 동부 시간(서머타임 반영)으로 바꾼다
    utc = pd.to_datetime(e["acceptanceDateTime"], utc=True, errors="coerce")
    e["accepted"] = utc.dt.tz_convert("America/New_York").dt.tz_localize(None)
    e["filing_date"] = pd.to_datetime(e["filingDate"])
    e["ticker"] = ticker
    return e[["ticker", "filing_date", "accepted"]]


def react_dates(events: pd.DataFrame, calendar: pd.DatetimeIndex) -> pd.DataFrame:
    """접수 시각 → 반응일 (거래일 달력 기준). 16:00 이후면 다음 거래일."""
    import numpy as np
    cal = pd.DatetimeIndex(sorted(pd.DatetimeIndex(calendar).unique()))
    # 접수 시각이 없으면 장 마감 후로 본다 (보수적: 하루 늦게 반영)
    acc = events["accepted"].fillna(events["filing_date"] + pd.Timedelta(hours=17))
    day = acc.dt.normalize().to_numpy()
    after_close = (acc.dt.hour >= 16).to_numpy()
    pos = cal.searchsorted(day, side="left")                     # 그날(거래일이면) 또는 다음 거래일
    same_day = np.zeros(len(pos), dtype=bool)
    ok = pos < len(cal)
    same_day[ok] = cal[pos[ok]] == day[ok]
    pos = pos + (after_close & same_day)                         # 장 마감 후 접수 → 다음 거래일
    out = events.copy()
    out["react_date"] = [cal[p] if p < len(cal) else pd.NaT for p in pos]
    out = out.dropna(subset=["react_date"])
    # 같은 날 여러 건(정정 등) → 하나
    return out.sort_values("accepted").drop_duplicates(["ticker", "react_date"]).reset_index(drop=True)


def collect(tickers: list[str], calendar: pd.DatetimeIndex, sleep_s: float = 0.15) -> pd.DataFrame:
    s = _session()
    cik_map = ticker_to_cik(s)
    raw = config.raw_dir("earnings")
    frames, missing = [], []
    for t in tickers:
        if is_etf(t):
            continue
        sub = _cached(raw / f"{t}.json", cik_map.get(to_sec(t)), s, sleep_s)
        if sub is None:
            missing.append(t)
            continue
        parts = [events_from_submissions(t, sub)]
        for old in PREDECESSOR_CIKS.get(t, []):
            parts.append(events_from_submissions(t, _cached(raw / f"{t}__{old}.json", old, s, sleep_s)))
        frames.append(pd.concat(parts, ignore_index=True))
    ev = react_dates(pd.concat(frames, ignore_index=True), calendar)
    ev.to_parquet(raw / "earnings.parquet", index=False)
    print(f"실적 공시 {ev['ticker'].nunique()}개 종목, {len(ev)}건. CIK 못 찾음: {missing or '없음'}")
    return ev


def load() -> pd.DataFrame:
    return pd.read_parquet(config.raw_dir("earnings") / "earnings.parquet")


def load_or_collect(ds: pd.DataFrame) -> pd.DataFrame:
    """캐시된 표가 있으면 읽고, 없으면 ds 의 SPY 거래일 달력으로 수집한다 (SEC_USER_AGENT 필요)."""
    from ..universe import CALENDAR_REFERENCE, all_tickers
    path = config.raw_dir("earnings") / "earnings.parquet"
    if path.exists():
        return pd.read_parquet(path)
    cal = pd.DatetimeIndex(ds.loc[ds["ticker"] == CALENDAR_REFERENCE, "date"])
    return collect(all_tickers(), cal)
