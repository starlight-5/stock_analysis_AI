"""기술 지표: RSI·ATR·ADX(Wilder 평활), OBV.

이 파일의 공식이 학습·서빙의 기준이다. 3단계 TypeScript 코드는 ml/SPEC.md 와 이 파일을 그대로 옮기고,
일치 테스트(피처 소수점 6자리)로 확인한다. 그래서 벡터화보다 '한 줄씩 옮기기 쉬운' 반복문을 쓴다.

공통 규칙
- 입력은 수정주가(adjOpen/adjHigh/adjLow/adjClose, adjVolume).
- 값이 아직 없는 앞부분은 NaN (TypeScript 에서는 null).
- 시드(첫 값)는 처음 period 개의 단순 평균, 이후는 Wilder 평활 prev*(p-1)/p + x/p.
- 반올림하지 않는다.
"""
from __future__ import annotations

import numpy as np
import pandas as pd


def _as_float(a) -> np.ndarray:
    return np.asarray(a, dtype=np.float64)


def true_range(high, low, close) -> np.ndarray:
    """TR[i] = max(H-L, |H-C[i-1]|, |L-C[i-1]|), i>=1. TR[0] = NaN."""
    h, l, c = _as_float(high), _as_float(low), _as_float(close)
    n = len(c)
    tr = np.full(n, np.nan)
    for i in range(1, n):
        tr[i] = max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
    return tr


def rsi(close, period: int = 14) -> np.ndarray:
    """Wilder RSI. 첫 값은 인덱스 period.

    avg_loss == 0 이면 RSI = 100 (단, avg_gain 도 0 이면 50).
    """
    c = _as_float(close)
    n = len(c)
    out = np.full(n, np.nan)
    if n <= period:
        return out
    gain_sum = 0.0
    loss_sum = 0.0
    for i in range(1, period + 1):
        d = c[i] - c[i - 1]
        if d > 0:
            gain_sum += d
        elif d < 0:
            loss_sum += -d
    avg_gain = gain_sum / period
    avg_loss = loss_sum / period
    out[period] = _rsi_value(avg_gain, avg_loss)
    for i in range(period + 1, n):
        d = c[i] - c[i - 1]
        gain = d if d > 0 else 0.0
        loss = -d if d < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        out[i] = _rsi_value(avg_gain, avg_loss)
    return out


def _rsi_value(avg_gain: float, avg_loss: float) -> float:
    if avg_loss == 0.0:
        return 50.0 if avg_gain == 0.0 else 100.0
    rs = avg_gain / avg_loss
    return 100.0 - 100.0 / (1.0 + rs)


def atr(high, low, close, period: int = 14) -> np.ndarray:
    """Wilder ATR. 첫 값은 인덱스 period (TR[1..period] 의 단순 평균)."""
    tr = true_range(high, low, close)
    n = len(tr)
    out = np.full(n, np.nan)
    if n <= period:
        return out
    a = float(np.sum(tr[1 : period + 1])) / period
    out[period] = a
    for i in range(period + 1, n):
        a = (a * (period - 1) + tr[i]) / period
        out[i] = a
    return out


def adx(high, low, close, period: int = 14) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Wilder ADX, +DI, −DI.

    +DM = up   if up > down and up > 0 else 0   (up = H[i]-H[i-1], down = L[i-1]-L[i])
    −DM = down if down > up and down > 0 else 0
    TR·±DM 의 Wilder 합: 첫 값 = 처음 period 개 합, 이후 S = S - S/p + x
    DI 는 인덱스 period 부터, DX 의 Wilder 평균인 ADX 는 인덱스 2*period-1 부터.
    TR 합이 0 이면 DI = 0, DI 합이 0 이면 DX = 0.
    """
    h, l, c = _as_float(high), _as_float(low), _as_float(close)
    n = len(c)
    plus_di = np.full(n, np.nan)
    minus_di = np.full(n, np.nan)
    adx_out = np.full(n, np.nan)
    if n < 2 * period:
        return adx_out, plus_di, minus_di

    tr = true_range(h, l, c)
    pdm = np.zeros(n)
    mdm = np.zeros(n)
    for i in range(1, n):
        up = h[i] - h[i - 1]
        down = l[i - 1] - l[i]
        pdm[i] = up if (up > down and up > 0) else 0.0
        mdm[i] = down if (down > up and down > 0) else 0.0

    s_tr = float(np.sum(tr[1 : period + 1]))
    s_p = float(np.sum(pdm[1 : period + 1]))
    s_m = float(np.sum(mdm[1 : period + 1]))
    dx = np.full(n, np.nan)
    for i in range(period, n):
        if i > period:
            s_tr = s_tr - s_tr / period + tr[i]
            s_p = s_p - s_p / period + pdm[i]
            s_m = s_m - s_m / period + mdm[i]
        p = 0.0 if s_tr == 0 else 100.0 * s_p / s_tr
        m = 0.0 if s_tr == 0 else 100.0 * s_m / s_tr
        plus_di[i] = p
        minus_di[i] = m
        tot = p + m
        dx[i] = 0.0 if tot == 0 else 100.0 * abs(p - m) / tot

    first = 2 * period - 1
    a = float(np.sum(dx[period : first + 1])) / period
    adx_out[first] = a
    for i in range(first + 1, n):
        a = (a * (period - 1) + dx[i]) / period
        adx_out[i] = a
    return adx_out, plus_di, minus_di


def obv(close, volume) -> np.ndarray:
    """OBV[0] = 0, 종가가 오르면 +거래량, 내리면 −거래량, 같으면 그대로.

    절대값은 시작일에 따라 달라지므로 모델 입력으로는 변화량(차분)이나 정규화한 값을 쓴다 (2단계).
    """
    c, v = _as_float(close), _as_float(volume)
    n = len(c)
    out = np.zeros(n)
    for i in range(1, n):
        if c[i] > c[i - 1]:
            out[i] = out[i - 1] + v[i]
        elif c[i] < c[i - 1]:
            out[i] = out[i - 1] - v[i]
        else:
            out[i] = out[i - 1]
    return out


def add_indicators(df: pd.DataFrame, rsi_period=14, atr_period=14, adx_period=14) -> pd.DataFrame:
    """한 종목의 일봉(날짜 오름차순)에 지표 컬럼을 붙인다. 입력 컬럼: adj_high, adj_low, adj_close, adj_volume."""
    out = df.copy()
    h, l, c, v = out["adj_high"], out["adj_low"], out["adj_close"], out["adj_volume"]
    out["rsi"] = rsi(c, rsi_period)
    out["atr"] = atr(h, l, c, atr_period)
    a, p, m = adx(h, l, c, adx_period)
    out["adx"], out["plus_di"], out["minus_di"] = a, p, m
    out["obv"] = obv(c, v)
    return out
