"""Tiingo 일봉 수집 (무료 플랜: 시간당 50회, 하루 1,000회, 월 고유 종목 500개, 개인 내부 사용만).

- 종목당 1회 호출로 15년치를 받아 raw/tiingo/{TICKER}.parquet 에 저장한다.
- 이미 받은 종목은 건너뛴다 → 끊겨도 같은 셀을 다시 실행하면 이어서 받는다.
- 호출 기록(raw/tiingo/_calls.json)으로 최근 1시간·24시간 호출 수를 세어 한도를 넘지 않는다.
  Colab 세션이 바뀌어도 기록이 Drive 에 남아 있어 한도 계산이 이어진다.
- 받은 데이터는 개인 내부 사용만 가능하다. ml/data/ 는 .gitignore 대상이며 커밋하지 않는다.
"""
from __future__ import annotations

import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

import pandas as pd
import requests

from .. import config
from ..universe import to_tiingo

BASE = "https://api.tiingo.com/tiingo/daily/{ticker}/prices"

COLUMN_MAP = {
    "date": "date",
    "open": "open", "high": "high", "low": "low", "close": "close", "volume": "volume",
    "adjOpen": "adj_open", "adjHigh": "adj_high", "adjLow": "adj_low",
    "adjClose": "adj_close", "adjVolume": "adj_volume",
    "divCash": "div_cash", "splitFactor": "split_factor",
}


class RateLimited(Exception):
    pass


class CallLog:
    """호출 시각 기록. 시간당·하루 한도 계산에 쓴다."""

    def __init__(self, path: Path, now: Callable[[], datetime] | None = None):
        self.path = path
        self.now = now or (lambda: datetime.now(timezone.utc))
        self.calls: list[datetime] = []
        if path.exists():
            self.calls = [datetime.fromisoformat(s) for s in json.loads(path.read_text())]

    def _recent(self, window: timedelta) -> list[datetime]:
        cut = self.now() - window
        return [c for c in self.calls if c > cut]

    def used_last_hour(self) -> int:
        return len(self._recent(timedelta(hours=1)))

    def used_last_day(self) -> int:
        return len(self._recent(timedelta(days=1)))

    def seconds_until_slot(self, per_hour: int) -> float:
        recent = sorted(self._recent(timedelta(hours=1)))
        if len(recent) < per_hour:
            return 0.0
        oldest_blocking = recent[len(recent) - per_hour]
        return max(0.0, (oldest_blocking + timedelta(hours=1) - self.now()).total_seconds()) + 5

    def record(self) -> None:
        self.calls = self._recent(timedelta(days=2)) + [self.now()]
        self.path.write_text(json.dumps([c.isoformat() for c in self.calls]))


def raw_path(ticker: str) -> Path:
    return config.raw_dir("tiingo") / f"{ticker}.parquet"


def fetch_one(ticker: str, token: str, start: str, end: str | None = None,
              session: requests.Session | None = None) -> pd.DataFrame:
    s = session or requests.Session()
    params = {"startDate": start, "format": "json", "resampleFreq": "daily"}
    if end:
        params["endDate"] = end
    r = s.get(BASE.format(ticker=to_tiingo(ticker)), params=params,
              headers={"Authorization": f"Token {token}", "Content-Type": "application/json"},
              timeout=60)
    if r.status_code == 429:
        raise RateLimited(r.text[:200])
    if r.status_code == 404:
        raise LookupError(f"{ticker}: Tiingo 에 없는 티커 (404)")
    r.raise_for_status()
    data = r.json()
    if not isinstance(data, list):
        # 한도 초과 등은 200 + 메시지 객체로 올 때가 있다
        msg = json.dumps(data)[:200]
        if "limit" in msg.lower():
            raise RateLimited(msg)
        raise RuntimeError(f"{ticker}: 예상치 못한 응답 {msg}")
    df = pd.DataFrame(data)
    if df.empty:
        return df
    df = df.rename(columns=COLUMN_MAP)[list(COLUMN_MAP.values())]
    df["date"] = pd.to_datetime(df["date"], utc=True).dt.tz_localize(None).dt.normalize()
    df.insert(0, "ticker", ticker)
    return df


def collect(
    tickers: list[str],
    start: str = config.HISTORY_START,
    end: str | None = None,
    wait: bool = False,
    max_calls: int | None = None,
    session: requests.Session | None = None,
    sleep: Callable[[float], None] = time.sleep,
    log: CallLog | None = None,
    token: str | None = None,
) -> dict:
    """아직 안 받은 종목을 한도 안에서 받는다.

    wait=False: 이번 시간 한도(45회)를 다 쓰면 멈추고 '언제 다시 실행할지' 알려 준다.
    wait=True : 한도가 풀릴 때까지 기다렸다가 끝까지 받는다 (약 3시간, Colab 브라우저를 열어 둘 것).
    """
    token = token or config.require_env("TIINGO_API_KEY")
    log = log or CallLog(config.raw_dir("tiingo") / "_calls.json")
    per_hour, per_day = config.TIINGO.calls_per_hour, config.TIINGO.calls_per_day
    todo = [t for t in tickers if not raw_path(t).exists()]
    done, failed, calls = [], {}, 0
    print(f"받을 종목 {len(todo)}개 (이미 받음 {len(tickers) - len(todo)}개)")

    for t in todo:
        if max_calls is not None and calls >= max_calls:
            break
        if log.used_last_day() >= per_day:
            print("하루 한도 도달 — 내일 다시 실행하세요.")
            break
        wait_s = log.seconds_until_slot(per_hour)
        if wait_s > 0:
            if not wait:
                print(f"이번 시간 한도({per_hour}회) 도달. 약 {wait_s / 60:.0f}분 뒤 다시 실행하세요.")
                break
            print(f"한도 대기 {wait_s / 60:.1f}분 ...")
            sleep(wait_s)
        try:
            log.record()
            calls += 1
            df = fetch_one(t, token, start, end, session)
        except RateLimited as e:
            print(f"Tiingo 가 한도 초과로 응답: {e}")
            if not wait:
                break
            sleep(3600)
            continue
        except Exception as e:  # 한 종목 실패가 전체를 멈추지 않게
            failed[t] = str(e)[:300]
            print(f"  실패 {t}: {failed[t]}")
            continue
        if df.empty:
            failed[t] = "빈 응답"
            continue
        df.to_parquet(raw_path(t), index=False)
        done.append(t)
        print(f"  {t}: {len(df)}행 {df['date'].min().date()} ~ {df['date'].max().date()}")

    remaining = [t for t in tickers if not raw_path(t).exists()]
    return {"downloaded": done, "failed": failed, "remaining": remaining,
            "used_last_hour": log.used_last_hour(), "used_last_day": log.used_last_day()}


def load_all(tickers: list[str] | None = None) -> pd.DataFrame:
    files = sorted(config.raw_dir("tiingo").glob("*.parquet"))
    frames = [pd.read_parquet(f) for f in files if tickers is None or f.stem in tickers]
    if not frames:
        raise FileNotFoundError("raw/tiingo 에 받은 파일이 없습니다. 먼저 collect() 를 실행하세요.")
    return pd.concat(frames, ignore_index=True).sort_values(["ticker", "date"]).reset_index(drop=True)
