"""대상 종목: S&P 100 구성 종목 + SPY + SPDR 섹터 ETF 11개 (약 113개).

S&P 100 목록은 수집 시점에 S&P 공식 자료로 한 번 확인하고 고친다 (구성 종목은 분기마다 바뀐다).
현재 구성 종목만 쓰므로 생존 편향이 있다 → 보고서에 한계로 적는다.

티커 표기: 이 프로젝트의 표준은 점(BRK.B). Tiingo 요청 때만 하이픈(BRK-B)으로 바꾼다.
"""
from __future__ import annotations

# 2026-09-21 리밸런싱 기준 101개 (GOOG·GOOGL 둘 다 포함). 확인: 2026-12-19, Wikipedia S&P 100 구성표 +
# S&P DJI 발표(2026-03 리밸런싱: MU·LRCX·AMAT·GEV 편입 / PYPL·AIG·MET·TGT 편출,
# 2026-09 리밸런싱: DELL·PANW·ANET·SNDK 편입 / NKE·CL·SPG 등 편출).
SP100: tuple[str, ...] = (
    "AAPL", "ABBV", "ABT", "ACN", "ADBE", "AMAT", "AMD", "AMGN", "AMT", "AMZN",
    "ANET", "AVGO", "AXP", "BA", "BAC", "BKNG", "BLK", "BMY", "BNY", "BRK.B",
    "C", "CAT", "CMCSA", "COF", "COP", "COST", "CRM", "CSCO", "CVS", "CVX",
    "DE", "DELL", "DHR", "DIS", "DUK", "EMR", "FDX", "GD", "GE", "GEV",
    "GILD", "GM", "GOOG", "GOOGL", "GS", "HD", "IBM", "INTC", "INTU", "ISRG",
    "JNJ", "JPM", "KO", "LIN", "LLY", "LMT", "LOW", "LRCX", "MA", "MCD",
    "MDLZ", "MDT", "META", "MMM", "MO", "MRK", "MS", "MSFT", "MU", "NEE",
    "NFLX", "NOW", "NVDA", "ORCL", "PANW", "PEP", "PFE", "PG", "PLTR", "PM",
    "QCOM", "RTX", "SBUX", "SCHW", "SNDK", "SO", "T", "TMO", "TMUS", "TSLA",
    "TXN", "UBER", "UNH", "UNP", "UPS", "USB", "V", "VZ", "WFC", "WMT",
    "XOM",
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
