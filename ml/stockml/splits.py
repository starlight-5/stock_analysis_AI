"""워크포워드 분할 + purge/embargo.

테스트 = 한 해(Y). 학습 = 그 앞 전부(확장 창). 학습 끝 val_years 년은 조기 종료용 검증.
라벨은 t+1 ~ t+N 일 가격을 보므로, 다음 구간 시작 전 purge(N) + embargo 거래일 안의 행은 앞 구간에서 뺀다.
    [ 학습 ........ ][purge+emb][ 검증 ][purge+emb][ 테스트 (Y년) ]
거래일은 전체 데이터에 나온 날짜(= SPY 거래일)로 센다.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from . import config


@dataclass
class Fold:
    name: str
    train: np.ndarray   # 샘플 행 인덱스
    val: np.ndarray
    test: np.ndarray
    test_start: pd.Timestamp | None
    test_end: pd.Timestamp | None


def _gap_before(cal: np.ndarray, start: np.datetime64, gap: int) -> np.datetime64:
    """start 보다 gap 거래일 앞선 날 (이 날 '이하'만 앞 구간에 남긴다)."""
    pos = np.searchsorted(cal, start, side="left")
    return cal[max(pos - gap - 1, 0)]


def walk_forward(dates: np.ndarray, sample_idx: np.ndarray,
                 p: config.SplitParams = config.SPLIT, last_year: int | None = None) -> list[Fold]:
    """dates: 전체 행 날짜 [N], sample_idx: 쓸 수 있는 샘플 행. 테스트 해마다 Fold 하나."""
    dates = np.asarray(dates, dtype="datetime64[ns]")
    cal = np.unique(dates)
    sd = dates[sample_idx]
    gap = p.purge_days + p.embargo_days
    last_year = last_year or pd.Timestamp(cal[-1]).year
    folds = []
    for y in range(p.first_test_year, last_year + 1):
        t0 = np.datetime64(f"{y}-01-01")
        t1 = np.datetime64(f"{y + 1}-01-01")
        test = sample_idx[(sd >= t0) & (sd < t1)]
        if not len(test):
            continue
        folds.append(_make(f"test_{y}", sample_idx, sd, cal, t0, gap, p.val_years, test))
    return folds


def final_fold(dates: np.ndarray, sample_idx: np.ndarray, p: config.SplitParams = config.SPLIT) -> Fold:
    """내보낼 최종 모델: 마지막 날까지 전부 학습 (끝 val_years 년은 조기 종료용)."""
    dates = np.asarray(dates, dtype="datetime64[ns]")
    cal = np.unique(dates)
    sd = dates[sample_idx]
    end = cal[-1] + np.timedelta64(1, "D")
    return _make("final", sample_idx, sd, cal, end, p.purge_days + p.embargo_days, p.val_years,
                 np.array([], dtype=sample_idx.dtype), purge_test=False)


def _make(name, sample_idx, sd, cal, t0, gap, val_years, test, purge_test: bool = True) -> Fold:
    train_end = _gap_before(cal, t0, gap) if purge_test else cal[-1]
    v0 = np.datetime64(pd.Timestamp(train_end) - pd.DateOffset(years=val_years))
    tr_end = _gap_before(cal, v0, gap)
    train = sample_idx[sd <= tr_end]
    val = sample_idx[(sd >= v0) & (sd <= train_end)]
    ts = pd.Timestamp(t0) if len(test) else None
    te = pd.Timestamp(sd[np.isin(sample_idx, test)].max()) if len(test) else None
    return Fold(name, train, val, test, ts, te)
