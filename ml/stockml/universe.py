"""대상 종목: S&P 100 구성 종목 + SPY + SPDR 섹터 ETF 11개 (약 113개).

S&P 100 목록은 수집 시점에 S&P 공식 자료로 한 번 확인하고 고친다 (구성 종목은 분기마다 바뀐다).
현재 구성 종목만 쓰므로 생존 편향이 있다 → 보고서에 한계로 적는다.

티커 표기: 이 프로젝트의 표준은 점(BRK.B). Tiingo 요청 때만 하이픈(BRK-B)으로 바꾼다.
"""
from __future__ import annotations

SP100: tuple[str, ...] = (
    "AAPL", "ABBV", "ABT", "ACN", "ADBE", "AIG", "AMD", "AMGN", "AMT", "AMZN",
    "AVGO", "AXP", "BA", "BAC", "BK", "BKNG", "BLK", "BMY", "BRK.B", "C",
    "CAT", "CHTR", "CL", "CMCSA", "COF", "COP", "COST", "CRM", "CSCO", "CVS",
    "CVX", "DE", "DHR", "DIS", "DUK", "EMR", "F", "FDX", "GD", "GE",
    "GILD", "GM", "GOOG", "GOOGL", "GS", "HD", "HON", "IBM", "INTC", "INTU",
    "ISRG", "JNJ", "JPM", "KO", "LIN", "LLY", "LMT", "LOW", "MA", "MCD",
    "MDLZ", "MDT", "MET", "META", "MMM", "MO", "MRK", "MS", "MSFT", "NEE",
    "NFLX", "NKE", "NOW", "NVDA", "ORCL", "PEP", "PFE", "PG", "PLTR", "PM",
    "PYPL", "QCOM", "RTX", "SBUX", "SCHW", "SO", "SPG", "T", "TGT", "TMO",
    "TMUS", "TSLA", "TXN", "UNH", "UNP", "UPS", "USB", "V", "VZ", "WFC",
    "WMT", "XOM",
)

MARKET_ETF: tuple[str, ...] = ("SPY",)

SECTOR_ETFS: tuple[str, ...] = (
    "XLB", "XLC", "XLE", "XLF", "XLI", "XLK", "XLP", "XLRE", "XLU", "XLV", "XLY",
)

ETFS: tuple[str, ...] = MARKET_ETF + SECTOR_ETFS

# 품질 검사에서 거래일 기준으로 쓰는 종목 (NYSE 영업일마다 거래됨)
CALENDAR_REFERENCE = "SPY"


def all_tickers() -> list[str]:
    seen: dict[str, None] = {}
    for t in ETFS + SP100:  # SPY 먼저 — 거래일 기준이라 가장 먼저 받는다
        seen.setdefault(t, None)
    return list(seen)


def is_etf(ticker: str) -> bool:
    return ticker in ETFS


def to_tiingo(ticker: str) -> str:
    return ticker.replace(".", "-").lower()


def to_sec(ticker: str) -> str:
    """SEC company_tickers.json 은 BRK-B 처럼 하이픈을 쓴다."""
    return ticker.replace(".", "-").upper()
