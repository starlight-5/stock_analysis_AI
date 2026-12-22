"""5단계 일일 파이프라인용 DB 동기화 (Supabase Postgres, Prisma 가 만든 표).

    python ml/scripts/sync_db.py daily [--days 30]    # FRED 거시(+금리·물가·고용 요약) + SEC 재무 + 실적 발표일·회사 전망 → DB (GitHub Actions, 매일 UTC 21시)
    python ml/scripts/sync_db.py seed-prices          # 로컬 Tiingo 원본(raw/tiingo) → ml_price (처음 한 번, 로컬에서만)

- 재무는 학습 때와 같은 point-in-time 계산(stockml.collect.edgar)을 거래일마다 해서 ml_fundamental 에 넣는다.
  시가총액·PER·ROE·PS 는 그날 가격이 있어야 하므로 앱(TypeScript)이 가격과 합쳐 계산한다.
- 거래일 달력은 DB 의 SPY 날짜 + 앞으로 10 평일 (오늘 장 마감 뒤 공시의 반응일을 미리 넣기 위해. 휴장일은 무시).
- 저장소가 공개이므로 로그에는 개수·날짜만 찍고 데이터 값은 찍지 않는다.
- 필요한 환경 변수: DATABASE_URL, FRED_API_KEY, SEC_USER_AGENT  (seed-prices 는 DATABASE_URL 만)
"""
from __future__ import annotations

import argparse
import math
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from stockml import config  # noqa: E402
from stockml.collect import earnings, edgar, fred, outlook, tiingo  # noqa: E402
from stockml.universe import SP100, all_tickers  # noqa: E402

PRICE_WINDOW_DAYS = 700  # 앱이 Tiingo 에서 다시 받는 창과 같게 (달력일)


def connect():
    """DATABASE_URL 을 직접 나눠 연결한다. 비밀번호에 [ ] @ 같은 문자가 이스케이프 없이 들어 있어도 되게
    마지막 '@' 기준으로 자르고, Prisma 전용 쿼리 옵션(pgbouncer 등)은 버린다."""
    import psycopg
    from urllib.parse import parse_qsl, unquote

    url = config.require_env("DATABASE_URL")
    rest = url.split("://", 1)[1]
    rest, _, query = rest.partition("?")
    cred, _, hostpart = rest.rpartition("@")
    user, _, password = cred.partition(":")
    hostport, _, dbname = hostpart.partition("/")
    host, _, port = hostport.partition(":")
    opts = {k: v for k, v in parse_qsl(query) if k in {"sslmode", "options"}}
    return psycopg.connect(host=host, port=int(port or 5432), dbname=dbname or "postgres",
                           user=unquote(user), password=unquote(password),
                           sslmode=opts.get("sslmode", "require"), prepare_threshold=None)


def _v(x):
    if x is None:
        return None
    if isinstance(x, (pd.Timestamp, np.datetime64)):
        return None if pd.isna(x) else pd.Timestamp(x).strftime("%Y-%m-%d")
    x = float(x)
    return None if math.isnan(x) or math.isinf(x) else x


def upsert(conn, table: str, cols: list[str], key: list[str], rows: list[tuple]) -> int:
    if not rows:
        return 0
    q = ", ".join(f'"{c}"' for c in cols)
    ph = ", ".join(["%s"] * len(cols))
    upd = ", ".join(f'"{c}" = EXCLUDED."{c}"' for c in cols if c not in key) or None
    conflict = ", ".join(f'"{c}"' for c in key)
    sql = f'INSERT INTO "{table}" ({q}) VALUES ({ph}) ON CONFLICT ({conflict}) ' + (
        f"DO UPDATE SET {upd}" if upd else "DO NOTHING")
    with conn.cursor() as cur:
        for i in range(0, len(rows), 2000):
            cur.executemany(sql, rows[i:i + 2000])
    conn.commit()
    return len(rows)


def calendar(conn, ahead: int = 10) -> pd.DatetimeIndex:
    with conn.cursor() as cur:
        cur.execute("""SELECT date FROM ml_price WHERE ticker = 'SPY' ORDER BY date""")
        days = [r[0] for r in cur.fetchall()]
    if days:
        cal = pd.to_datetime(pd.Series(days))
    else:  # 첫 실행: 앱 Cron 이 아직 가격을 받기 전 → 평일 달력으로 대신한다 (휴장일 차이는 다음 날 SPY 로 바로잡힌다)
        print("ml_price 에 SPY 가 아직 없어 평일 달력을 씁니다")
        cal = pd.Series(pd.bdate_range(date.today() - timedelta(days=PRICE_WINDOW_DAYS), date.today() - timedelta(days=1)))
    extra, d = [], cal.iloc[-1]
    while len(extra) < ahead:
        d += pd.Timedelta(days=1)
        if d.weekday() < 5:
            extra.append(d)
    return pd.DatetimeIndex(list(cal) + extra)


def sync_macro(conn, days: int) -> int:
    start = (date.today() - timedelta(days=days)).isoformat()
    df = fred.collect(start=start)
    rows = [(d.strftime("%Y-%m-%d"), _v(v), _v(u)) for d, v, u in zip(df["date"], df["vix"], df["us10y"])]
    return upsert(conn, "ml_macro", ["date", "vix", "us10y"], ["date"], rows)


def sync_macro_context(conn) -> int:
    """기준금리·물가·고용 요약 → ml_macro_context (토론 자료 전용). 실패해도 다른 동기화는 계속한다."""
    import json
    try:
        ctx = fred.context()
    except Exception as e:  # noqa: BLE001
        print(f"ml_macro_context 건너뜀: {type(e).__name__}")
        return 0
    with conn.cursor() as cur:
        cur.execute(
            'INSERT INTO "ml_macro_context" ("date", "data", "updatedAt") VALUES (%s, %s::jsonb, now()) '
            'ON CONFLICT ("date") DO UPDATE SET "data" = EXCLUDED."data", "updatedAt" = now()',
            (date.today().isoformat(), json.dumps(ctx)))
    conn.commit()
    return 1


def sync_fundamentals(conn, cal: pd.DatetimeIndex, days: int) -> int:
    long = edgar.collect(list(SP100))
    q, inst = edgar.quarterly_flows(long), edgar.instants(long)
    cut = cal[-1] - pd.Timedelta(days=days)
    dates = cal[cal > cut].to_numpy()
    rows = []
    for t in SP100:
        out = {}
        for item, name in (("net_income", "niTtm"), ("revenue", "revenueTtm"), ("eps_diluted", "epsTtm")):
            qi = q[(q["ticker"] == t) & (q["item"] == item)].sort_values("filed")
            out[name] = edgar._ttm_asof(qi, dates)
        for item, name in (("equity", "equity"), ("shares", "shares")):
            ii = inst[(inst["ticker"] == t) & (inst["item"] == item)].sort_values("filed")
            val, ref_end = edgar._latest_asof(ii, dates)
            stale = (dates - ref_end) > np.timedelta64(edgar.MAX_INSTANT_AGE_DAYS, "D")
            out[name] = np.where(stale, np.nan, val)
            if item == "shares":
                out["sharesEnd"] = np.where(stale, np.datetime64("NaT", "ns"), ref_end)
        for k, d in enumerate(dates):
            rows.append((t, _v(d), *(_v(out[c][k]) for c in
                                     ("niTtm", "revenueTtm", "epsTtm", "equity", "shares", "sharesEnd"))))
    cols = ["ticker", "date", "niTtm", "revenueTtm", "epsTtm", "equity", "shares", "sharesEnd"]
    return upsert(conn, "ml_fundamental", cols, ["ticker", "date"], rows)


def sync_earnings(conn, cal: pd.DatetimeIndex) -> int:
    ev = earnings.collect(list(SP100), cal)
    rows = [(t, d.strftime("%Y-%m-%d"), a.to_pydatetime() if not pd.isna(a) else None)
            for t, d, a in zip(ev["ticker"], ev["react_date"], ev["accepted"])]
    rows = [r for r in rows if r[2] is not None]
    return upsert(conn, "ml_earnings", ["ticker", "reactDate", "accepted"], ["ticker", "reactDate"], rows)


def sync_outlook(conn) -> int:
    """실적 발표문의 전망 부분 → ml_outlook (토론 자료 전용). 새 발표문만 받는다. 실패해도 다른 동기화는 끝난 뒤다."""
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT "ticker", "filed" FROM "ml_outlook"')
            known = {(t, d) for t, d in cur.fetchall()}
        rows, failed = outlook.collect(list(SP100), known, edgar._session())
    except Exception as e:  # noqa: BLE001
        conn.rollback()
        print(f"ml_outlook 건너뜀: {type(e).__name__}")
        return 0
    if failed:
        print(f"ml_outlook 받기 실패 {failed}종목 (다음 실행에서 다시)")
    return upsert(conn, "ml_outlook", ["ticker", "filed", "text"], ["ticker", "filed"], rows)


def seed_prices(conn) -> int:
    start = pd.Timestamp(date.today() - timedelta(days=PRICE_WINDOW_DAYS))
    df = tiingo.load_all(all_tickers())
    df = df[df["date"] >= start]
    rows = [(r.ticker, r.date.strftime("%Y-%m-%d"), _v(r.adj_open), _v(r.adj_high), _v(r.adj_low), _v(r.adj_close),
             _v(r.adj_volume), _v(r.close), _v(r.div_cash) or 0.0, _v(r.split_factor) or 1.0)
            for r in df.itertuples(index=False)]
    rows = [r for r in rows if None not in r[2:8]]
    cols = ["ticker", "date", "open", "high", "low", "close", "volume", "closeRaw", "divCash", "splitFactor"]
    return upsert(conn, "ml_price", cols, ["ticker", "date"], rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["daily", "seed-prices"])
    ap.add_argument("--days", type=int, default=30, help="daily: 다시 계산할 최근 기간(달력일)")
    a = ap.parse_args()
    with connect() as conn:
        if a.cmd == "seed-prices":
            print(f"ml_price {seed_prices(conn)}행")
            return
        cal = calendar(conn)
        print(f"거래일 달력 {cal[0].date()} ~ {cal[-1].date()} ({len(cal)}일, 앞으로 10 평일 포함)")
        print(f"ml_macro {sync_macro(conn, a.days + 10)}행")
        print(f"ml_macro_context {sync_macro_context(conn)}행")
        print(f"ml_fundamental {sync_fundamentals(conn, cal, a.days)}행")
        print(f"ml_earnings {sync_earnings(conn, cal)}행")
        print(f"ml_outlook {sync_outlook(conn)}행")


if __name__ == "__main__":
    main()
