"""최종 모델 학습 → ONNX + 정규화 JSON + 일치 테스트 정답 파일.

파일 (모두 ml/artifacts/, 이름에 같은 버전 {DATASET_VERSION}_{MODEL_VERSION}):
  model_{ver}.onnx        입력 daily[B,60,12] · weekly[B,52,4] · static[B,7] (정규화 후), 출력 probs[B,3] (−1,0,+1)
  norm_{ver}.json         피처 이름·평균·표준편차·창 길이·클래스 순서
  golden_{ver}.json       3단계 TypeScript 일치 테스트 정답 (합성 가격 → 지표·피처 6자리, 확률 4자리)
  model_{ver}.meta.json   학습 구간·검증 점수·ONNX 와 PyTorch 차이

정답 파일은 **합성 가격**으로 만든다 (Tiingo 원본 가격은 공유 불가라 저장소에 넣지 않는다).
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from . import config, features, indicators, splits, train

INPUT_NAMES = ["daily", "weekly", "static"]


def version() -> str:
    return f"{config.DATASET_VERSION}_{config.MODEL_VERSION}"


def norm_json(norm: features.Norm, kind: str) -> dict:
    j = norm.to_json()
    j.update({
        "version": version(),
        "model_kind": kind,
        "classes": [-1, 0, 1],
        "daily_window": config.FEATURES.daily_window,
        "weekly_window": config.FEATURES.weekly_window,
        "vol_lookback": config.FEATURES.vol_lookback,
        "nan_fill": "정규화 뒤 NaN·inf 는 0",
        "input_names": INPUT_NAMES,
        "output_name": "probs",
    })
    return j


def export_onnx(model: torch.nn.Module, path: Path, opset: int = 17) -> None:
    model = model.cpu().eval()
    Ld, Lw = config.FEATURES.daily_window, config.FEATURES.weekly_window
    ex = (torch.zeros(2, Ld, len(features.DAILY)), torch.zeros(2, Lw, len(features.WEEKLY)),
          torch.zeros(2, len(features.STATIC)))
    dyn = {n: {0: "batch"} for n in INPUT_NAMES + ["probs"]}
    torch.onnx.export(model, ex, str(path), input_names=INPUT_NAMES, output_names=["probs"],
                      dynamic_axes=dyn, opset_version=opset, dynamo=False)


def onnx_predict(path: Path, xd, xw, xs) -> np.ndarray:
    import onnxruntime as ort
    sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    return sess.run(["probs"], {"daily": xd, "weekly": xw, "static": xs})[0]


# ── 합성 가격으로 만드는 일치 테스트 정답 ────────────────────────────
def synthetic_calendar(n: int = 420, start: str = "2023-01-02", seed: int = 0) -> pd.DatetimeIndex:
    """재현 가능한 가짜 거래일. 휴장일처럼 일부 평일을 빼서 짧은 주도 만든다."""
    rng = np.random.default_rng(seed)
    days = pd.bdate_range(start, periods=int(n * 1.05))
    return days[np.sort(rng.choice(len(days), n, replace=False))]


def synthetic_series(seed: int, n: int = 420, start: str = "2023-01-02", is_etf: bool = False,
                     ticker: str | None = None, calendar: pd.DatetimeIndex | None = None) -> pd.DataFrame:
    """재현 가능한 가짜 일봉 (같은 calendar 를 주면 여러 종목이 같은 날짜를 쓴다)."""
    days = calendar if calendar is not None else synthetic_calendar(n, start, seed)
    n = len(days)
    rng = np.random.default_rng(seed + 1000)
    ret = rng.normal(0.0004, 0.018, n)
    close = 100.0 * np.exp(np.cumsum(ret))
    open_ = close * np.exp(rng.normal(0, 0.006, n))
    high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, 0.008, n)))
    low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, 0.008, n)))
    vol = np.round(rng.lognormal(15, 0.4, n))
    vol[rng.choice(n, 3, replace=False)] = 0.0            # 거래량 0 인 날도 넣는다
    g = pd.DataFrame({"ticker": ticker or f"SYN{seed}", "date": days, "adj_open": open_, "adj_high": high,
                      "adj_low": low, "adj_close": close, "adj_volume": vol})
    g["vix"] = 15 + 5 * np.sin(np.arange(n) / 30)
    g["us10y"] = 4 + 0.3 * np.cos(np.arange(n) / 50)
    if is_etf:
        g["per"] = g["roe"] = g["ps"] = np.nan
    else:
        g["per"] = 20 + 3 * np.sin(np.arange(n) / 60)
        g["roe"] = 0.15 + 0.02 * np.cos(np.arange(n) / 40)
        g["ps"] = 4 + 0.5 * np.sin(np.arange(n) / 70)
        g.loc[: 80, ["per", "roe", "ps"]] = np.nan          # 앞부분 재무 없음
    g["is_etf"] = float(is_etf)
    p = config.INDICATORS
    g = indicators.add_indicators(g, p.rsi_period, p.atr_period, p.adx_period)
    g["label"] = 0.0
    g["label_exit_return"] = 0.0
    g["label_hit_day"] = 0.0
    return g


def synthetic_earnings(ticker: str, calendar: pd.DatetimeIndex, seed: int) -> pd.DataFrame:
    """약 63거래일(±3) 간격 반응일. 마지막 것은 데이터 끝에서 조금 떨어지게 해 '곧 발표' 구간도 생긴다."""
    rng = np.random.default_rng(seed + 2000)
    i, out = 20, []
    while i < len(calendar) - 15:
        out.append(calendar[i])
        i += 63 + int(rng.integers(-3, 4))
    return pd.DataFrame({"ticker": ticker, "react_date": out})


def _r(a, d):
    a = np.asarray(a, dtype=np.float64)
    return [None if not np.isfinite(v) else round(float(v), d) for v in a.ravel()]


def _fmt_dates(x) -> list[str]:
    return [d.strftime("%Y-%m-%d") for d in pd.to_datetime(pd.Series(x))]


PRICE_COLS = ("adj_open", "adj_high", "adj_low", "adj_close", "adj_volume")


def golden(model: torch.nn.Module, norm: features.Norm, onnx_path: Path, last_k: int = 5) -> dict:
    """합성 SPY(시장) + 합성 종목 3개(1개는 ETF). 종목마다 SPY 와 함께 피처를 만든다."""
    cal = synthetic_calendar()
    spy = synthetic_series(100, is_etf=True, ticker="SPY", calendar=cal)
    cases = []
    for seed, etf in ((1, False), (2, False), (3, True)):
        name = f"SYN{seed}"
        g = synthetic_series(seed, is_etf=etf, calendar=cal)
        ev = pd.DataFrame(columns=["ticker", "react_date"]) if etf else synthetic_earnings(name, cal, seed)
        fs = features.build(pd.concat([spy, g], ignore_index=True), earnings=ev)
        rows = np.flatnonzero(fs.ticker == name)
        off = rows[0]
        idx = rows[fs.valid[rows]][-last_k:]
        xd, xw, xs = features.windows(fs, idx, norm)
        p_onnx = onnx_predict(onnx_path, xd, xw, xs)
        with torch.no_grad():
            p_torch = model.cpu().eval()(torch.from_numpy(xd), torch.from_numpy(xw), torch.from_numpy(xs)).numpy()
        sl = slice(off, off + len(rows))
        cases.append({
            "name": name + ("_etf" if etf else ""),
            "input": {
                "date": _fmt_dates(g["date"]),
                **{k: _r(g[k], 10) for k in PRICE_COLS + ("vix", "us10y", "per", "roe", "ps")},
                "is_etf": bool(etf),
                "earnings_react_dates": _fmt_dates(ev["react_date"]),
            },
            "expected": {
                "indicators": {k: _r(g[k], 6) for k in ("rsi", "atr", "adx", "plus_di", "minus_di", "obv")},
                "daily_features": {n: _r(fs.D[sl, i].astype(np.float64), 6) for i, n in enumerate(features.DAILY)},
                "weekly_features": {n: _r(fs.W[sl, i].astype(np.float64), 6) for i, n in enumerate(features.WEEKLY)},
                "static_features": {n: _r(fs.S[sl, i].astype(np.float64), 6) for i, n in enumerate(features.STATIC)},
                "first_valid_index": int(np.flatnonzero(fs.valid[sl])[0]),
                "predict_index": (idx - off).tolist(),
                "weekly_window_index": (fs.widx[idx] - off).tolist(),
                "normalized_last": {"daily": _r(xd[-1], 6), "weekly": _r(xw[-1], 6), "static": _r(xs[-1], 6)},
                "probs": [_r(p, 4) for p in p_onnx],
                "max_abs_diff_onnx_vs_torch": float(np.abs(p_onnx - p_torch).max()),
            },
        })
    return {
        "version": version(),
        "tolerance": {"features": 1e-6, "probs": 1e-4},
        "note": "합성 가격. 지표·피처는 소수 6자리, 확률은 4자리까지 같아야 한다. null = NaN. "
                "시장 피처는 market(합성 SPY) 로 만든다.",
        "market": {"ticker": "SPY", "date": _fmt_dates(spy["date"]),
                   **{k: _r(spy[k], 10) for k in PRICE_COLS + ("vix",)}},
        "cases": cases,
    }


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(ds: pd.DataFrame, kind: str, max_epochs: int | None = None, out_dir: Path | None = None,
        device=None, log=print, earnings: pd.DataFrame | None = None) -> dict:
    """마지막 날까지 전부 학습(끝 1년은 조기 종료용) → 내보내기 → 검증."""
    out_dir = out_dir or config.artifacts_dir()
    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    v = version()
    fs = features.build(ds, earnings=earnings)
    fold = splits.final_fold(fs.date, fs.sample_index)
    log(f"[final] {kind} train {len(fold.train):,} val {len(fold.val):,}")
    norm = features.Norm.fit(fs, fold.train)
    gw = train.GpuWindows(fs, norm, device)
    model = train.fit_torch(kind, fs, gw, fold, max_epochs=max_epochs, log=log)
    val_prob = train.predict_torch(model, gw, fold.val)
    val_metrics = train.classification_metrics(train.to_class(fs.label[fold.val]), val_prob.argmax(1))

    # 체크포인트 (data/models, Drive 에 저장될 수 있음) + 서빙 파일 (artifacts)
    ckpt = config.models_dir() / f"{kind}_{v}.pt"
    torch.save({"state_dict": model.state_dict(), "kind": kind, "params": config.model_params()}, ckpt)
    onnx_path = out_dir / f"model_{v}.onnx"
    export_onnx(model, onnx_path)
    (out_dir / f"norm_{v}.json").write_text(json.dumps(norm_json(norm, kind), indent=1), encoding="utf-8")

    # 실제 검증 샘플로 ONNX ↔ PyTorch 비교
    chk = fold.val[:: max(1, len(fold.val) // 2000)]
    xd, xw, xs = features.windows(fs, chk, norm)
    with torch.no_grad():
        p_t = model.cpu().eval()(torch.from_numpy(xd), torch.from_numpy(xw), torch.from_numpy(xs)).numpy()
    diff = float(np.abs(onnx_predict(onnx_path, xd, xw, xs) - p_t).max())
    log(f"  ONNX vs PyTorch 최대 차이 {diff:.2e} ({len(chk)}개)")
    if diff > 1e-4:
        raise RuntimeError(f"ONNX 출력이 PyTorch 와 다릅니다: {diff}")

    gold = golden(model, norm, onnx_path)
    (out_dir / f"golden_{v}.json").write_text(json.dumps(gold, ensure_ascii=False), encoding="utf-8")

    meta = {
        "version": v, "model_kind": kind, "params": config.model_params(),
        "train_rows": int(len(fold.train)), "val_rows": int(len(fold.val)),
        "train_end": str(pd.Timestamp(fs.date[fold.train].max()).date()),
        "val_range": [str(pd.Timestamp(fs.date[fold.val].min()).date()),
                      str(pd.Timestamp(fs.date[fold.val].max()).date())],
        "val_metrics": val_metrics,
        "onnx_vs_torch_max_abs_diff": diff,
        "onnx_bytes": onnx_path.stat().st_size,
        "onnx_sha256": sha256(onnx_path),
        "checkpoint": ckpt.name,
    }
    (out_dir / f"model_{v}.meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"  저장: {onnx_path.name} ({meta['onnx_bytes'] / 1e6:.1f} MB), norm/golden/meta")
    return meta
