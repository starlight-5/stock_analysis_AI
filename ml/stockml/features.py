"""모델 입력 피처 (공식은 SPEC.md '모델 입력' 절과 같다. 3단계 TypeScript 가 그대로 옮긴다).

한 종목의 수정 일봉(adj_open/high/low/close/volume) + 지표(rsi, atr, adx, plus_di, minus_di, obv)
+ 거시(vix, us10y) + 재무(per, roe, ps) 에서 세 종류를 만든다.

  일봉 피처 (날마다 12개)        → 최근 60일 창  [60, 12]
  주봉 피처 (날마다 4개, 부분 주) → 최근 52주 창  [52, 4]
      완료된 주의 값 = 그 주 마지막 거래일의 값, 마지막 칸 = t 가 속한 주의 t 까지 값
  정적 피처 (t 하루치 7개)        → [7]

모든 값은 t 일과 그 이전 데이터만 쓴다 (미래 정보 없음).
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from . import config

DAILY = ["ret1", "gap", "body", "range", "atr_pct", "rsi", "adx", "di_diff",
         "vol_ratio", "obv_slope", "ma20_dist", "ma60_dist"]
WEEKLY = ["w_ret", "w_range", "w_vol_ratio", "ma50_dist"]
STATIC = ["log_per", "roe", "log_ps", "has_fund", "vix", "us10y", "is_etf"]


def _sma(x: np.ndarray, n: int) -> np.ndarray:
    """단순 이동평균. 앞 n−1 개는 NaN."""
    s = pd.Series(x).rolling(n, min_periods=n).mean()
    return s.to_numpy()


def _rolling_sum(x: np.ndarray, n: int) -> np.ndarray:
    return pd.Series(x).rolling(n, min_periods=n).sum().to_numpy()


def _shift(x: np.ndarray, k: int = 1) -> np.ndarray:
    out = np.full_like(x, np.nan, dtype=np.float64)
    out[k:] = x[:-k]
    return out


def daily_features(g: pd.DataFrame, vol_lookback: int = config.FEATURES.vol_lookback) -> np.ndarray:
    """한 종목(날짜 오름차순) → [n, 12]."""
    o, h, l, c = (g[f"adj_{k}"].to_numpy(np.float64) for k in ("open", "high", "low", "close"))
    v = g["adj_volume"].to_numpy(np.float64)
    pc = _shift(c)
    with np.errstate(divide="ignore", invalid="ignore"):
        vol_sum = _rolling_sum(v, vol_lookback)
        obv = g["obv"].to_numpy(np.float64)
        obv_chg = obv - _shift(obv, vol_lookback)
        feats = np.column_stack([
            np.log(c / pc),                                        # ret1
            np.log(o / pc),                                        # gap
            np.log(c / o),                                         # body
            (h - l) / c,                                           # range
            g["atr"].to_numpy(np.float64) / c,                     # atr_pct
            g["rsi"].to_numpy(np.float64) / 100.0,                 # rsi
            g["adx"].to_numpy(np.float64) / 100.0,                 # adx
            (g["plus_di"].to_numpy(np.float64) - g["minus_di"].to_numpy(np.float64)) / 100.0,  # di_diff
            np.log((v + 1.0) / (vol_sum / vol_lookback + 1.0)),    # vol_ratio
            np.where(vol_sum > 0, obv_chg / vol_sum, 0.0),         # obv_slope
            c / _sma(c, 20) - 1.0,                                 # ma20_dist
            c / _sma(c, 60) - 1.0,                                 # ma60_dist
        ])
    feats[~np.isfinite(feats)] = np.nan
    # obv_slope 는 앞 vol_lookback 일이 없으면 NaN
    feats[: vol_lookback, DAILY.index("obv_slope")] = np.nan
    return feats


def week_keys(dates: pd.Series) -> np.ndarray:
    """주 구분 키 = 그 주 월요일 날짜 (월~일 한 주)."""
    d = pd.to_datetime(dates).dt.normalize()
    return (d - pd.to_timedelta(d.dt.weekday, unit="D")).to_numpy()


def weekly_partial_features(g: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """한 종목 → (날마다 '그 주의 그날까지' 주봉 피처 [n, 4], 주 번호 [n])."""
    h, l, c = (g[f"adj_{k}"].to_numpy(np.float64) for k in ("high", "low", "close"))
    v = g["adj_volume"].to_numpy(np.float64)
    wk = week_keys(g["date"])
    grp = np.concatenate([[0], np.cumsum(wk[1:] != wk[:-1])])          # 0,0,0,1,1,...
    s = pd.DataFrame({"g": grp, "h": h, "l": l, "v": v})
    wh = s.groupby("g")["h"].cummax().to_numpy()
    wl = s.groupby("g")["l"].cummin().to_numpy()
    wv = (s.groupby("g")["v"].cumsum() / (s.groupby("g").cumcount() + 1)).to_numpy()
    # 직전 주 마지막 거래일 종가
    last_idx = pd.Series(np.arange(len(c))).groupby(grp).max().to_numpy()
    prev_close_by_grp = np.concatenate([[np.nan], c[last_idx[:-1]]])
    pwc = prev_close_by_grp[grp]
    with np.errstate(divide="ignore", invalid="ignore"):
        feats = np.column_stack([
            np.log(c / pwc),                                       # w_ret
            (wh - wl) / c,                                         # w_range
            np.log((wv + 1.0) / (_sma(v, 60) + 1.0)),              # w_vol_ratio
            c / _sma(c, 50) - 1.0,                                 # ma50_dist
        ])
    feats[~np.isfinite(feats)] = np.nan
    return feats, grp


def static_features(g: pd.DataFrame) -> np.ndarray:
    """한 종목 → [n, 7]. 재무·거시가 없으면 NaN (정규화 뒤 0 이 된다)."""
    n = len(g)
    col = lambda name: g[name].to_numpy(np.float64) if name in g else np.full(n, np.nan)
    per, roe, ps = col("per"), col("roe"), col("ps")
    with np.errstate(divide="ignore", invalid="ignore"):
        log_per = np.where(per > 0, np.log(np.clip(per, 1.0, 1000.0)), np.nan)
        log_ps = np.where(ps > 0, np.log(np.clip(ps, 0.05, 200.0)), np.nan)
    is_etf = g["is_etf"].to_numpy(np.float64) if "is_etf" in g else np.zeros(n)
    return np.column_stack([
        log_per,
        np.clip(roe, -1.0, 1.0),
        log_ps,
        np.isfinite(roe).astype(np.float64),                       # has_fund
        col("vix"),
        col("us10y"),
        is_etf,
    ])


@dataclass
class FeatureSet:
    """전체 종목을 이어 붙인 배열. 창은 인덱스로 꺼낸다."""
    ticker: np.ndarray      # [N] str
    date: np.ndarray        # [N] datetime64
    label: np.ndarray       # [N] −1/0/1/NaN
    exit_ret: np.ndarray    # [N] 라벨 청산 수익률
    hit_day: np.ndarray     # [N]
    raw: dict               # 비교 규칙용 원 지표 (adx, plus_di, minus_di)
    D: np.ndarray           # [N, Fd] 일봉 피처 (정규화 전)
    W: np.ndarray           # [N, Fw] 부분 주봉 피처 (정규화 전)
    S: np.ndarray           # [N, Fs] 정적 피처 (정규화 전)
    widx: np.ndarray        # [N, 52] 주봉 창 인덱스 (없으면 −1)
    valid: np.ndarray       # [N] 창이 다 찼고 라벨이 있는 행

    @property
    def sample_index(self) -> np.ndarray:
        return np.flatnonzero(self.valid)


def build(ds: pd.DataFrame, p: config.FeatureParams = config.FEATURES) -> FeatureSet:
    ds = ds.sort_values(["ticker", "date"]).reset_index(drop=True)
    Ld, Lw = p.daily_window, p.weekly_window
    Ds, Ws, Ss, Widx, Vd = [], [], [], [], []
    offset = 0
    for _, g in ds.groupby("ticker", sort=False):
        n = len(g)
        d = daily_features(g, p.vol_lookback)
        w, grp = weekly_partial_features(g)
        s = static_features(g)
        # 주봉 창: 직전 Lw−1 개 완료 주의 마지막 날 + 오늘
        last_idx = pd.Series(np.arange(n)).groupby(grp).max().to_numpy()
        padded = np.concatenate([np.full(Lw - 1, -1), last_idx])
        wi = padded[grp[:, None] + np.arange(Lw - 1)]                  # [n, Lw−1]
        wi = np.concatenate([wi, np.arange(n)[:, None]], axis=1)       # [n, Lw]
        wi_g = np.where(wi >= 0, wi + offset, -1)
        # 창 안 값이 모두 있어야 한다
        row_d = np.isfinite(d).all(axis=1)
        d_ok = pd.Series(row_d.astype(int)).rolling(Ld, min_periods=Ld).sum().to_numpy() == Ld
        row_w = np.isfinite(w).all(axis=1)
        w_ok = np.where(wi >= 0, row_w[np.clip(wi, 0, None)], False).all(axis=1)
        Ds.append(d); Ws.append(w); Ss.append(s); Widx.append(wi_g); Vd.append(d_ok & w_ok)
        offset += n
    label = ds["label"].to_numpy(np.float64)
    valid = np.concatenate(Vd) & np.isfinite(label)
    return FeatureSet(
        ticker=ds["ticker"].to_numpy(),
        date=ds["date"].to_numpy(),
        label=label,
        exit_ret=ds["label_exit_return"].to_numpy(np.float64),
        hit_day=ds["label_hit_day"].to_numpy(np.float64),
        raw={k: ds[k].to_numpy(np.float64) for k in ("adx", "plus_di", "minus_di", "adj_close", "is_etf")},
        D=np.concatenate(Ds).astype(np.float32),
        W=np.concatenate(Ws).astype(np.float32),
        S=np.concatenate(Ss).astype(np.float32),
        widx=np.concatenate(Widx).astype(np.int64),
        valid=valid,
    )


# ── 정규화 ────────────────────────────────────────────────────────────
@dataclass
class Norm:
    """z-점수 정규화. 학습 구간 행으로 평균·표준편차를 구하고, NaN 은 정규화 뒤 0(=평균)으로 채운다."""
    d_mean: np.ndarray
    d_std: np.ndarray
    w_mean: np.ndarray
    w_std: np.ndarray
    s_mean: np.ndarray
    s_std: np.ndarray

    @staticmethod
    def fit(fs: FeatureSet, rows: np.ndarray) -> "Norm":
        def ms(x):
            m = np.nanmean(x, axis=0)
            sd = np.nanstd(x, axis=0)
            sd = np.where(~np.isfinite(sd) | (sd < 1e-8), 1.0, sd)
            return np.nan_to_num(m).astype(np.float32), sd.astype(np.float32)
        dm, ds_ = ms(fs.D[rows]); wm, ws = ms(fs.W[rows]); sm, ss = ms(fs.S[rows])
        return Norm(dm, ds_, wm, ws, sm, ss)

    def to_json(self) -> dict:
        return {
            "daily": {"names": DAILY, "mean": self.d_mean.tolist(), "std": self.d_std.tolist()},
            "weekly": {"names": WEEKLY, "mean": self.w_mean.tolist(), "std": self.w_std.tolist()},
            "static": {"names": STATIC, "mean": self.s_mean.tolist(), "std": self.s_std.tolist()},
        }

    @staticmethod
    def from_json(j: dict) -> "Norm":
        a = lambda k, f: np.asarray(j[k][f], dtype=np.float32)
        return Norm(a("daily", "mean"), a("daily", "std"), a("weekly", "mean"), a("weekly", "std"),
                    a("static", "mean"), a("static", "std"))


def _z(x: np.ndarray, m: np.ndarray, s: np.ndarray) -> np.ndarray:
    z = (x - m) / s
    return np.nan_to_num(z, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)


def windows(fs: FeatureSet, idx: np.ndarray, norm: Norm, daily_window: int = config.FEATURES.daily_window):
    """샘플 행 인덱스 → (일봉 [B, Ld, Fd], 주봉 [B, Lw, Fw], 정적 [B, Fs]) 정규화된 float32."""
    idx = np.asarray(idx)
    di = idx[:, None] + np.arange(-daily_window + 1, 1)
    xd = _z(fs.D[di], norm.d_mean, norm.d_std)
    xw = _z(fs.W[fs.widx[idx]], norm.w_mean, norm.w_std)
    xs = _z(fs.S[idx], norm.s_mean, norm.s_std)
    return xd, xw, xs


def tabular(fs: FeatureSet, idx: np.ndarray) -> np.ndarray:
    """LightGBM 용 평면 피처: 오늘 일봉·주봉·정적 + 최근 수익률 요약."""
    idx = np.asarray(idx)
    r = fs.D[:, DAILY.index("ret1")]
    def ret_sum(n):
        return r[idx[:, None] + np.arange(-n + 1, 1)].sum(axis=1)
    vol20 = r[idx[:, None] + np.arange(-19, 1)].std(axis=1)
    w_ret = fs.W[:, WEEKLY.index("w_ret")][fs.widx[idx][:, -4:]]     # 최근 4주 주간 수익률
    return np.column_stack([fs.D[idx], fs.W[idx], fs.S[idx],
                            ret_sum(5), ret_sum(20), ret_sum(60), vol20, w_ret]).astype(np.float32)


TABULAR_NAMES = DAILY + WEEKLY + STATIC + ["ret5", "ret20", "ret60", "vol20", "w_ret_l4", "w_ret_l3", "w_ret_l2", "w_ret_l1"]
