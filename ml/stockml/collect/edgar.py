"""SEC EDGAR 재무 (companyfacts API, 무료, 키 없음 — User-Agent 필수, 초당 10회 이하).

미래 정보 차단(point-in-time):
  각 값은 '공시일(filed)' 이후에만 쓸 수 있다. 같은 기간 값이 정정 공시로 여러 번 나오면
  가장 먼저 공시된 값을 쓴다 (나중 정정값은 그 당시에 알 수 없었으므로).

뽑는 값 (분기 단위로 정리)
  net_income  : NetIncomeLoss
  revenue     : Revenues / RevenueFromContractWithCustomerExcludingAssessedTax / SalesRevenueNet (먼저 있는 것)
  eps_diluted : EarningsPerShareDiluted
  equity      : StockholdersEquity (시점 값)
  shares      : dei:EntityCommonStockSharesOutstanding (시점 값, 표지에 적힌 발행주식수)
분기 흐름 값(순이익·매출·EPS)은 기간 80~100일짜리를 분기로 쓰고, 4분기는 연간(350~380일) − 1~3분기 합으로 만든다.
"""
from __future__ import annotations

import json
import time

import numpy as np
import pandas as pd
import requests

from .. import config
from ..universe import to_sec

TICKER_MAP_URL = "https://www.sec.gov/files/company_tickers.json"
FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"

FLOW_CONCEPTS = {
    "net_income": ["NetIncomeLoss"],
    "revenue": ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"],
    "eps_diluted": ["EarningsPerShareDiluted"],
}
INSTANT_CONCEPTS = {"equity": ("us-gaap", ["StockholdersEquity"]),
                    "shares": ("dei", ["EntityCommonStockSharesOutstanding"])}
FORMS = {"10-Q", "10-K", "10-Q/A", "10-K/A", "20-F", "40-F"}


def _session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": config.require_env("SEC_USER_AGENT"), "Accept-Encoding": "gzip, deflate"})
    return s


def ticker_to_cik(session: requests.Session) -> dict[str, int]:
    r = session.get(TICKER_MAP_URL, timeout=60)
    r.raise_for_status()
    return {v["ticker"].upper(): int(v["cik_str"]) for v in r.json().values()}


def fetch_facts(cik: int, session: requests.Session) -> dict:
    r = session.get(FACTS_URL.format(cik=cik), timeout=120)
    r.raise_for_status()
    return r.json()


def _units(facts: dict, taxonomy: str, concept: str) -> list[dict]:
    node = facts.get("facts", {}).get(taxonomy, {}).get(concept)
    if not node:
        return []
    units = node["units"]
    key = next((u for u in ("USD", "USD/shares", "shares") if u in units), next(iter(units)))
    return units[key]


def facts_to_long(ticker: str, facts: dict) -> pd.DataFrame:
    """companyfacts JSON → (ticker, item, start, end, filed, form, val) 긴 표."""
    rows = []
    for item, concepts in FLOW_CONCEPTS.items():
        for concept in concepts:
            vals = _units(facts, "us-gaap", concept)
            if vals:
                rows += [(item, v.get("start"), v["end"], v["filed"], v.get("form"), v["val"]) for v in vals]
                break  # 먼저 있는 개념 하나만
    for item, (tax, concepts) in INSTANT_CONCEPTS.items():
        for concept in concepts:
            vals = _units(facts, tax, concept)
            if vals:
                rows += [(item, None, v["end"], v["filed"], v.get("form"), v["val"]) for v in vals]
                break
    df = pd.DataFrame(rows, columns=["item", "start", "end", "filed", "form", "val"])
    df = df[df["form"].isin(FORMS)]
    for c in ("start", "end", "filed"):
        df[c] = pd.to_datetime(df[c])
    df.insert(0, "ticker", ticker)
    return df.reset_index(drop=True)


def quarterly_flows(long: pd.DataFrame) -> pd.DataFrame:
    """분기 흐름 값 표: ticker, item, end, filed, val. 4분기는 연간 − 1~3분기로 만든다."""
    f = long[long["start"].notna()].copy()
    f["days"] = (f["end"] - f["start"]).dt.days
    # 같은 (item, start, end) 는 가장 먼저 공시된 값
    f = f.sort_values("filed").drop_duplicates(["ticker", "item", "start", "end"], keep="first")
    q = f[f["days"].between(80, 100)]
    y = f[f["days"].between(350, 380)]
    out = [q[["ticker", "item", "start", "end", "filed", "val"]]]
    derived = []
    for _, a in y.iterrows():
        inside = q[(q["ticker"] == a["ticker"]) & (q["item"] == a["item"])
                   & (q["start"] >= a["start"] - pd.Timedelta(days=7)) & (q["end"] < a["end"] - pd.Timedelta(days=30))]
        inside = inside.sort_values("end").drop_duplicates("end").tail(3)
        if len(inside) != 3:
            continue
        has_q4 = ((q["ticker"] == a["ticker"]) & (q["item"] == a["item"])
                  & ((q["end"] - a["end"]).abs() <= pd.Timedelta(days=7))).any()
        if has_q4:
            continue
        derived.append((a["ticker"], a["item"], inside["end"].max() + pd.Timedelta(days=1), a["end"],
                        max(a["filed"], inside["filed"].max()), a["val"] - inside["val"].sum()))
    if derived:
        out.append(pd.DataFrame(derived, columns=["ticker", "item", "start", "end", "filed", "val"]))
    return pd.concat(out, ignore_index=True).sort_values(["ticker", "item", "end"]).reset_index(drop=True)


def instants(long: pd.DataFrame) -> pd.DataFrame:
    i = long[long["start"].isna()]
    i = i.sort_values("filed").drop_duplicates(["ticker", "item", "end"], keep="first")
    return i[["ticker", "item", "end", "filed", "val"]].reset_index(drop=True)


def collect(tickers: list[str], sleep_s: float = 0.15) -> pd.DataFrame:
    """ETF 를 뺀 종목의 companyfacts 를 받아 raw/edgar/{TICKER}.json 으로 캐시하고 긴 표를 저장한다."""
    from ..universe import is_etf

    s = _session()
    cik_map = ticker_to_cik(s)
    raw = config.raw_dir("edgar")
    frames, missing = [], []
    for t in tickers:
        if is_etf(t):
            continue
        cache = raw / f"{t}.json"
        if cache.exists():
            facts = json.loads(cache.read_text(encoding="utf-8"))
        else:
            cik = cik_map.get(to_sec(t))
            if cik is None:
                missing.append(t)
                continue
            facts = fetch_facts(cik, s)
            cache.write_text(json.dumps(facts), encoding="utf-8")
            time.sleep(sleep_s)
        frames.append(facts_to_long(t, facts))
    long = pd.concat(frames, ignore_index=True)
    long.to_parquet(raw / "facts_long.parquet", index=False)
    print(f"EDGAR {long['ticker'].nunique()}개 종목, {len(long)}행. CIK 못 찾음: {missing or '없음'}")
    return long


def load_long() -> pd.DataFrame:
    return pd.read_parquet(config.raw_dir("edgar") / "facts_long.parquet")


def point_in_time(prices: pd.DataFrame, long: pd.DataFrame) -> pd.DataFrame:
    """가격 표(ticker, date, close, split_factor)에 t일 기준으로 알 수 있었던 재무 값을 붙인다.

    추가 컬럼
      ni_ttm, revenue_ttm, eps_ttm : 공시일 ≤ t 인 최근 연속 4분기 합 (4개가 안 되면 NaN)
      equity, shares               : 공시일 ≤ t 인 가장 최근 시점 값
      market_cap = close(원주가) × shares × (shares 기준일 이후 t까지의 누적 분할 비율)
      per = market_cap / ni_ttm (순이익 ≤ 0 이면 NaN), roe = ni_ttm / equity, ps = market_cap / revenue_ttm
    공시일 '당일' 값은 쓰지 않는다 (장중 공시 시각을 모르므로 다음 거래일부터).
    """
    q = quarterly_flows(long)
    inst = instants(long)
    out = []
    for t, p in prices.groupby("ticker", sort=False):
        p = p.sort_values("date").copy()
        dates = p["date"].to_numpy()
        for item in ("net_income", "revenue", "eps_diluted"):
            qi = q[(q["ticker"] == t) & (q["item"] == item)].sort_values("filed")
            p[f"{item}_ttm"] = _ttm_asof(qi, dates)
        for item in ("equity", "shares"):
            ii = inst[(inst["ticker"] == t) & (inst["item"] == item)].sort_values("filed")
            val, ref_end = _latest_asof(ii, dates)
            p[item] = val
            if item == "shares":
                p["_shares_end"] = ref_end
        # 분할 보정: shares 기준일 다음 날 ~ t 의 split_factor 곱
        cum = p["split_factor"].fillna(1.0).cumprod().to_numpy()
        shares_end = p["_shares_end"].to_numpy()
        idx_end = np.searchsorted(dates, shares_end, side="right") - 1
        base = np.where(idx_end >= 0, cum[np.clip(idx_end, 0, None)], 1.0)  # 기준일이 가격 시작 전이면 1
        ratio = np.where(pd.isna(shares_end), np.nan, cum / base)
        p["market_cap"] = p["close"] * p["shares"] * ratio
        p = p.drop(columns="_shares_end").rename(columns={"net_income_ttm": "ni_ttm", "eps_diluted_ttm": "eps_ttm"})
        p["per"] = np.where(p["ni_ttm"] > 0, p["market_cap"] / p["ni_ttm"], np.nan)
        p["roe"] = np.where(p["equity"] > 0, p["ni_ttm"] / p["equity"], np.nan)
        p["ps"] = np.where(p["revenue_ttm"] > 0, p["market_cap"] / p["revenue_ttm"], np.nan)
        out.append(p)
    return pd.concat(out, ignore_index=True)


def _ttm_asof(qi: pd.DataFrame, dates: np.ndarray) -> np.ndarray:
    """각 날짜 d 에 대해 filed < d 인 분기들 중 가장 최근 4개 분기(끝나는 날짜 연속)의 합."""
    res = np.full(len(dates), np.nan)
    if qi.empty:
        return res
    filed = qi["filed"].to_numpy()
    change_points = np.unique(filed)
    for k, fp in enumerate(change_points):
        known = qi[qi["filed"] <= fp].sort_values("end").drop_duplicates("end", keep="first")
        last4 = known.tail(4)
        val = np.nan
        if len(last4) == 4:
            span = (last4["end"].iloc[-1] - last4["end"].iloc[0]).days
            if 250 <= span <= 300:  # 연속 4분기 (약 9개월 간격)
                val = last4["val"].sum()
        nxt = change_points[k + 1] if k + 1 < len(change_points) else None
        mask = dates > fp
        if nxt is not None:
            mask &= dates <= nxt
        res[mask] = val
    return res


def _latest_asof(ii: pd.DataFrame, dates: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    val = np.full(len(dates), np.nan)
    end = np.full(len(dates), np.datetime64("NaT", "ns"), dtype="datetime64[ns]")
    if ii.empty:
        return val, end
    # 공시일별로 그때까지 알려진 '기준일이 가장 늦은' 값
    known = ii.sort_values(["filed", "end"])
    best_end, best_val = None, None
    rows = []
    for fp, g in known.groupby("filed", sort=True):
        cand = g.sort_values("end").iloc[-1]
        if best_end is None or cand["end"] >= best_end:
            best_end, best_val = cand["end"], cand["val"]
        rows.append((fp, best_end, best_val))
    for k, (fp, e, v) in enumerate(rows):
        mask = dates > np.datetime64(fp)
        if k + 1 < len(rows):
            mask &= dates <= np.datetime64(rows[k + 1][0])
        val[mask] = v
        end[mask] = np.datetime64(e)
    return val, end
