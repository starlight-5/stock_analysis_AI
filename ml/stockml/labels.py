"""트리플 배리어 라벨.

진입: t일 종가 C_t (장 마감 후 판단 → 당일 종가 기준).
배리어: 목표가 U = C_t + k×ATR_t, 손절가 D = C_t − m×ATR_t, 기간 t+1 ~ t+N 거래일.
판정: j = 1..N 순서로 그날 고가·저가를 본다.
  - 고가 ≥ U 이고 저가 ≤ D (같은 날 둘 다) → −1  (일봉으로는 순서를 알 수 없으니 보수적으로 손절)
  - 고가 ≥ U → +1
  - 저가 ≤ D → −1
  - N일 동안 둘 다 아니면 0
  - 미래 봉이 N개 미만이거나 ATR 이 NaN 이면 라벨 없음(NaN) → 학습에서 뺀다.
청산가(수익률 계산용):
  - +1: 그날 시가가 이미 U 이상(갭 상승)이면 시가, 아니면 U
  - −1: 그날 시가가 이미 D 이하(갭 하락)이면 시가, 아니면 D
  - 0 : t+N 일 종가
같은 함수가 5단계 outcome 기록(N일 지난 예측의 실제 결과)에도 쓰인다.
"""
from __future__ import annotations

import numpy as np
import pandas as pd


def triple_barrier(
    open_, high, low, close, atr, k: float = 2.0, m: float = 1.0, horizon: int = 10
) -> pd.DataFrame:
    o = np.asarray(open_, dtype=np.float64)
    h = np.asarray(high, dtype=np.float64)
    lo = np.asarray(low, dtype=np.float64)
    c = np.asarray(close, dtype=np.float64)
    a = np.asarray(atr, dtype=np.float64)
    n = len(c)

    label = np.full(n, np.nan)
    hit_day = np.full(n, np.nan)
    exit_price = np.full(n, np.nan)
    upper = c + k * a
    lower = c - m * a

    for t in range(n):
        if np.isnan(a[t]) or t + horizon >= n:
            continue
        u, d = upper[t], lower[t]
        res = 0
        for j in range(1, horizon + 1):
            i = t + j
            up_hit = h[i] >= u
            dn_hit = lo[i] <= d
            if dn_hit:  # 손절 단독 또는 같은 날 둘 다 → −1
                res = -1
                exit_price[t] = o[i] if o[i] <= d else d
                hit_day[t] = j
                break
            if up_hit:
                res = 1
                exit_price[t] = o[i] if o[i] >= u else u
                hit_day[t] = j
                break
        if res == 0:
            exit_price[t] = c[t + horizon]
            hit_day[t] = horizon
        label[t] = res

    return pd.DataFrame(
        {
            "barrier_upper": np.where(np.isnan(a), np.nan, upper),
            "barrier_lower": np.where(np.isnan(a), np.nan, lower),
            "label": label,
            "label_hit_day": hit_day,
            "label_exit_return": exit_price / c - 1.0,
        }
    )


def add_labels(df: pd.DataFrame, k: float, m: float, horizon: int) -> pd.DataFrame:
    """한 종목(날짜 오름차순)에 라벨 컬럼을 붙인다. 입력: adj_open/high/low/close, atr."""
    lab = triple_barrier(
        df["adj_open"], df["adj_high"], df["adj_low"], df["adj_close"], df["atr"], k, m, horizon
    )
    lab.index = df.index
    return pd.concat([df, lab], axis=1)
