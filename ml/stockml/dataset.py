"""받은 원본을 합쳐 버전 붙은 데이터셋을 만든다.

출력 (processed/)
  dataset_{version}_{YYYY-MM}.parquet   종목·날짜별 가격 + 품질 플래그 + 지표 + 거시 + 재무 + 라벨
  quality_report_{version}_{YYYY-MM}.html / .json
  manifest_{version}_{YYYY-MM}.json     파라미터, 행 수, 기간, 파일 SHA-256 → 같은 결과를 다시 만들 수 있게
YYYY-MM 은 데이터 마지막 날짜의 연월.
"""
from __future__ import annotations

import hashlib
import json
import platform
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from . import config, indicators, labels, quality
from .universe import CALENDAR_REFERENCE, all_tickers, is_etf


def merge_macro(df: pd.DataFrame, macro: pd.DataFrame) -> pd.DataFrame:
    """t일 행에는 t일 '이전' 날짜의 거시 값만 붙인다 (FRED 는 다음 날 공개)."""
    m = macro.sort_values("date").rename(columns={"date": "macro_date"})
    out = pd.merge_asof(
        df.sort_values("date"), m, left_on="date", right_on="macro_date",
        direction="backward", allow_exact_matches=False,
    )
    return out.drop(columns="macro_date").sort_values(["ticker", "date"]).reset_index(drop=True)


def build(prices: pd.DataFrame, macro: pd.DataFrame | None = None,
          facts_long: pd.DataFrame | None = None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """반환: (데이터셋, 날짜 누락 표). 입력 prices 는 tiingo.load_all() 결과."""
    ip, lp, qp = config.INDICATORS, config.LABELS, config.QUALITY
    prices = prices.sort_values(["ticker", "date"]).reset_index(drop=True)
    flagged = quality.flag_rows(prices, qp.max_abs_daily_return)
    missing = quality.missing_dates(prices, CALENDAR_REFERENCE)

    parts = []
    for _, g in flagged.groupby("ticker", sort=False):
        g = indicators.add_indicators(g.reset_index(drop=True), ip.rsi_period, ip.atr_period, ip.adx_period)
        g = labels.add_labels(g, lp.k, lp.m, lp.horizon)
        parts.append(g)
    ds = pd.concat(parts, ignore_index=True)
    ds["is_etf"] = ds["ticker"].map(is_etf)

    if macro is not None:
        ds = merge_macro(ds, macro)
    if facts_long is not None and len(facts_long):
        from .collect.edgar import point_in_time

        stocks = ds[~ds["is_etf"]]
        fund = point_in_time(stocks[["ticker", "date", "close", "split_factor"]], facts_long)
        fund = fund.drop(columns=["close", "split_factor"])
        ds = ds.merge(fund, on=["ticker", "date"], how="left")
    return ds.sort_values(["ticker", "date"]).reset_index(drop=True), missing


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def save(ds: pd.DataFrame, missing: pd.DataFrame, out_dir: Path | None = None,
         version: str = config.DATASET_VERSION) -> dict:
    out_dir = out_dir or config.processed_dir()
    tag = f"{version}_{ds['date'].max():%Y-%m}"
    path = out_dir / f"dataset_{tag}.parquet"
    ds.to_parquet(path, index=False)
    report = quality.write_report(ds, missing, out_dir, tag, expected_tickers=all_tickers())

    lab = ds["label"].value_counts(dropna=False)
    manifest = {
        "tag": tag,
        "created_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "file": path.name,
        "sha256": _sha256(path),
        "rows": int(len(ds)),
        "tickers": sorted(ds["ticker"].unique().tolist()),
        "date_min": str(ds["date"].min().date()),
        "date_max": str(ds["date"].max().date()),
        "columns": list(ds.columns),
        "params": config.all_params(),
        "label_counts": {str(k): int(v) for k, v in lab.items()},
        "quality_totals": report["totals"],
        "env": {"python": platform.python_version(), "pandas": pd.__version__, "numpy": np.__version__},
        "known_limits": [
            "현재 S&P 100 구성 종목만 사용 → 생존 편향",
            "대상이 대형주 약 100종목 → 학습 데이터가 적음",
            "eps_ttm 은 분기 EPS 단순 합 (분할 사이에 걸치면 부정확) → PER 은 market_cap / ni_ttm 사용",
        ],
    }
    (out_dir / f"manifest_{tag}.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"저장: {path} ({len(ds):,}행) — 라벨 분포 {manifest['label_counts']}")
    return manifest


def load_latest(version: str | None = None, in_dir: Path | None = None) -> pd.DataFrame:
    """processed 폴더에서 같은 버전의 가장 최근 데이터셋을 읽는다."""
    version = version or config.DATASET_VERSION
    in_dir = in_dir or config.processed_dir()
    files = sorted(in_dir.glob(f"dataset_{version}_*.parquet"))
    if not files:
        raise FileNotFoundError(f"{in_dir} 에 dataset_{version}_*.parquet 가 없습니다. 1단계 노트북을 먼저 실행하세요.")
    return pd.read_parquet(files[-1])
