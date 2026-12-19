from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

from stockml import config
from stockml.collect import edgar, tiingo


@pytest.fixture(autouse=True)
def tmp_data(tmp_path, monkeypatch):
    monkeypatch.setenv("STOCKML_DATA_DIR", str(tmp_path))
    return tmp_path


class FakeResp:
    def __init__(self, status, payload):
        self.status_code, self._p, self.text = status, payload, str(payload)

    def json(self):
        return self._p

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


class FakeSession:
    def __init__(self):
        self.urls = []

    def get(self, url, params=None, headers=None, timeout=None):
        self.urls.append(url)
        assert headers["Authorization"] == "Token TEST"
        return FakeResp(200, [{"date": "2024-01-02T00:00:00.000Z", "open": 1, "high": 2, "low": 0.5,
                               "close": 1.5, "volume": 10, "adjOpen": 1, "adjHigh": 2, "adjLow": 0.5,
                               "adjClose": 1.5, "adjVolume": 10, "divCash": 0, "splitFactor": 1}])


class Clock:
    def __init__(self):
        self.t = datetime(2026, 1, 1, tzinfo=timezone.utc)

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.t += timedelta(seconds=s)


def test_collect_respects_hourly_budget_and_resumes():
    clock = Clock()
    log = tiingo.CallLog(config.raw_dir("tiingo") / "_calls.json", now=clock)
    tickers = [f"T{i}" for i in range(50)] + ["BRK.B"]
    s = FakeSession()

    r1 = tiingo.collect(tickers, wait=False, session=s, log=log, token="TEST")
    assert len(r1["downloaded"]) == 45 and len(r1["remaining"]) == 6

    # 같은 시간 안에 다시 실행 → 한 건도 안 받음
    r2 = tiingo.collect(tickers, wait=False, session=s, log=log, token="TEST")
    assert r2["downloaded"] == []

    # 1시간 뒤 → 나머지만 받음 (이미 받은 건 건너뜀)
    clock.sleep(3601)
    r3 = tiingo.collect(tickers, wait=False, session=s, log=log, token="TEST")
    assert len(r3["downloaded"]) == 6 and r3["remaining"] == []
    assert s.urls[-1].endswith("/brk-b/prices")
    assert len(s.urls) == 51


def test_collect_wait_mode_sleeps_instead_of_stopping():
    clock = Clock()
    log = tiingo.CallLog(config.raw_dir("tiingo") / "_calls.json", now=clock)
    r = tiingo.collect([f"T{i}" for i in range(100)], wait=True, session=FakeSession(), log=log,
                       token="TEST", sleep=clock.sleep)
    assert r["remaining"] == []
    assert log.used_last_hour() <= 45


def _fact(start, end, filed, val, form="10-Q"):
    return {"start": start, "end": end, "filed": filed, "val": val, "form": form}


def make_facts():
    ni = [
        _fact("2022-01-01", "2022-03-31", "2022-04-28", 10),
        _fact("2022-04-01", "2022-06-30", "2022-07-28", 20),
        _fact("2022-01-01", "2022-06-30", "2022-07-28", 30),  # 반기 누계 → 무시
        _fact("2022-07-01", "2022-09-30", "2022-10-27", 30),
        _fact("2022-01-01", "2022-12-31", "2023-02-01", 100, "10-K"),  # → 4분기 = 40
        _fact("2023-01-01", "2023-03-31", "2023-04-27", 50),
        _fact("2023-01-01", "2023-03-31", "2023-06-01", 999, "10-Q/A"),  # 정정 → 먼저 공시된 50 사용
    ]
    equity = [{"end": "2022-12-31", "filed": "2023-02-01", "val": 400, "form": "10-K"}]
    shares = [{"end": "2023-01-20", "filed": "2023-02-01", "val": 1000, "form": "10-K"}]
    return {"facts": {
        "us-gaap": {"NetIncomeLoss": {"units": {"USD": ni}},
                    "StockholdersEquity": {"units": {"USD": equity}}},
        "dei": {"EntityCommonStockSharesOutstanding": {"units": {"shares": shares}}},
    }}


def test_quarterly_flows_derive_q4_and_ignore_ytd():
    long = edgar.facts_to_long("AAA", make_facts())
    q = edgar.quarterly_flows(long)
    ni = q[q["item"] == "net_income"].set_index("end")["val"]
    assert ni[pd.Timestamp("2022-12-31")] == 40
    assert ni[pd.Timestamp("2023-03-31")] == 50
    assert len(ni) == 5


def test_concepts_are_combined_across_name_changes():
    facts = {"facts": {"us-gaap": {
        "SalesRevenueNet": {"units": {"USD": [_fact("2017-01-01", "2017-03-31", "2017-04-27", 5)]}},
        "RevenueFromContractWithCustomerExcludingAssessedTax": {"units": {"USD": [
            _fact("2018-01-01", "2018-03-31", "2018-04-26", 7),
            _fact("2017-01-01", "2017-03-31", "2017-04-27", 6)]}},  # 같은 기간·공시일 → 우선순위 낮아 버림
        "Revenues": {"units": {"USD": [_fact("2017-01-01", "2017-03-31", "2017-04-27", 5)]}},
    }}}
    q = edgar.quarterly_flows(edgar.facts_to_long("AAA", facts))
    rev = q[q["item"] == "revenue"].set_index("end")["val"]
    assert rev.to_dict() == {pd.Timestamp("2017-03-31"): 5, pd.Timestamp("2018-03-31"): 7}


def test_point_in_time_has_no_lookahead():
    long = edgar.facts_to_long("AAA", make_facts())
    dates = pd.bdate_range("2023-01-30", "2023-06-05")
    prices = pd.DataFrame({"ticker": "AAA", "date": dates, "close": 10.0, "split_factor": 1.0})
    # 2023-03-01 에 2:1 분할
    prices.loc[prices["date"] == pd.Timestamp("2023-03-01"), "split_factor"] = 2.0
    p = edgar.point_in_time(prices, long).set_index("date")

    assert np.isnan(p.loc["2023-02-01", "ni_ttm"])  # 공시 당일은 아직 모름
    assert p.loc["2023-02-02", "ni_ttm"] == 100  # 10+20+30+40
    assert p.loc["2023-04-28", "ni_ttm"] == 140  # 20+30+40+50
    assert p.loc["2023-06-05", "ni_ttm"] == 140  # 정정값 999 를 쓰지 않음
    assert p.loc["2023-02-02", "roe"] == pytest.approx(100 / 400)
    assert p.loc["2023-02-02", "market_cap"] == pytest.approx(10 * 1000)
    assert p.loc["2023-03-01", "market_cap"] == pytest.approx(10 * 2000)  # 분할 반영
    assert p.loc["2023-02-02", "per"] == pytest.approx(10_000 / 100)


def test_collect_merges_predecessor_cik_history(monkeypatch):
    """지주회사 재편으로 CIK 가 바뀐 종목은 이전 법인 공시까지 합쳐 과거 기간을 채운다."""
    old = {"facts": {"us-gaap": {"NetIncomeLoss": {"units": {"USD": [
        _fact("2020-01-01", "2020-03-31", "2020-04-28", 10),
        _fact("2021-01-01", "2021-03-31", "2021-04-28", 20),   # 재편 전 원 공시
    ]}}}}}
    new = {"facts": {"us-gaap": {"NetIncomeLoss": {"units": {"USD": [
        _fact("2021-01-01", "2021-03-31", "2021-08-01", 21),   # 같은 기간을 새 법인이 나중에 다시 보고 → 버림
        _fact("2022-01-01", "2022-03-31", "2022-04-28", 30),
    ]}}}}}
    fetched = []

    def fake_fetch(cik, session):
        fetched.append(cik)
        return {111: old, 222: new}[cik]

    monkeypatch.setattr(edgar, "_session", lambda: None)
    monkeypatch.setattr(edgar, "ticker_to_cik", lambda s: {"AAA": 222})
    monkeypatch.setattr(edgar, "fetch_facts", fake_fetch)
    monkeypatch.setattr(edgar, "PREDECESSOR_CIKS", {"AAA": [111]})

    long = edgar.collect(["AAA"], sleep_s=0)
    assert sorted(fetched) == [111, 222]
    ni = edgar.quarterly_flows(long)
    ni = ni[ni["item"] == "net_income"].set_index("end")["val"].to_dict()
    assert ni == {pd.Timestamp("2020-03-31"): 10, pd.Timestamp("2021-03-31"): 20, pd.Timestamp("2022-03-31"): 30}

    # 두 번째 실행은 캐시만 쓴다
    fetched.clear()
    edgar.collect(["AAA"], sleep_s=0)
    assert fetched == []
