"""2단계 학습·평가: LightGBM, FCN(단일 주기), FCN(다중 주기 + gate) 를 워크포워드로 비교한다.

평가 지표 (테스트 구간마다)
  - precision_buy : 모델이 +1(매수)이라고 한 것 중 실제 라벨 +1 비율
  - macro_f1      : 세 클래스 F1 평균
  - 백테스트      : 매수 신호가 난 날 진입 → 라벨 청산가로 나감, 왕복 비용 차감.
                    자본을 N(=라벨 기간) 칸으로 나눠 하루 한 칸씩 쓴다고 보고,
                    그날 진입한 거래들의 평균 순수익 / N 을 그날 수익률로 쌓는다 (진입일 기준 근사).
비교 대상
  - buy_hold_spy  : 테스트 구간 SPY 보유
  - always_buy    : 모든 종목·모든 날 진입 (같은 백테스트 규칙) — 신호 없이 사는 경우
  - adx_rule      : ADX > 25 이고 +DI > −DI 이면 매수
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass

import numpy as np
import pandas as pd
import torch
from torch import nn

from . import config, features, models, splits

CLASS_VALUES = np.array(models.CLASSES)          # (−1, 0, 1)


def to_class(label: np.ndarray) -> np.ndarray:
    """−1/0/1 → 0/1/2."""
    return (label + 1).astype(np.int64)


# ── 지표 ──────────────────────────────────────────────────────────────
def classification_metrics(y_true_cls: np.ndarray, y_pred_cls: np.ndarray) -> dict:
    f1s = []
    for c in range(3):
        tp = np.sum((y_pred_cls == c) & (y_true_cls == c))
        fp = np.sum((y_pred_cls == c) & (y_true_cls != c))
        fn = np.sum((y_pred_cls != c) & (y_true_cls == c))
        p = tp / (tp + fp) if tp + fp else 0.0
        r = tp / (tp + fn) if tp + fn else 0.0
        f1s.append(2 * p * r / (p + r) if p + r else 0.0)
    buy = y_pred_cls == 2
    return {
        "precision_buy": float(np.mean(y_true_cls[buy] == 2)) if buy.any() else float("nan"),
        "macro_f1": float(np.mean(f1s)),
        "accuracy": float(np.mean(y_true_cls == y_pred_cls)),
        "buy_rate": float(buy.mean()),
    }


def max_drawdown(equity: np.ndarray) -> float:
    if not len(equity):
        return 0.0
    peak = np.maximum.accumulate(equity)
    return float(np.min(equity / peak - 1.0))


def backtest(dates: np.ndarray, exit_ret: np.ndarray, signal: np.ndarray, all_days: np.ndarray,
             horizon: int = config.LABELS.horizon,
             cost_bps: float = config.BACKTEST.cost_bps_round_trip) -> dict:
    net = exit_ret[signal] - cost_bps / 1e4
    s = pd.Series(net, index=pd.to_datetime(dates[signal]))
    cohort = s.groupby(level=0).mean().reindex(pd.to_datetime(all_days), fill_value=0.0)
    equity = np.cumprod(1.0 + cohort.to_numpy() / horizon)
    return {
        "n_trades": int(signal.sum()),
        "avg_net_per_trade": float(net.mean()) if len(net) else float("nan"),
        "win_rate": float(np.mean(net > 0)) if len(net) else float("nan"),
        "total_return": float(equity[-1] - 1.0) if len(equity) else 0.0,
        "max_drawdown": max_drawdown(equity),
    }


def buy_hold(fs: features.FeatureSet, ticker: str, t0, t1) -> dict:
    m = (fs.ticker == ticker) & (fs.date >= np.datetime64(t0)) & (fs.date <= np.datetime64(t1))
    px = fs.raw["adj_close"][m]
    if len(px) < 2:
        return {"total_return": float("nan"), "max_drawdown": float("nan")}
    eq = px / px[0]
    return {"total_return": float(eq[-1] - 1.0), "max_drawdown": max_drawdown(eq)}


def evaluate(fs: features.FeatureSet, idx: np.ndarray, pred_cls: np.ndarray) -> dict:
    y = to_class(fs.label[idx])
    days = np.unique(fs.date[idx])
    out = classification_metrics(y, pred_cls)
    out.update({f"bt_{k}": v for k, v in backtest(fs.date[idx], fs.exit_ret[idx], pred_cls == 2, days).items()})
    return out


def reference_rows(fs: features.FeatureSet, idx: np.ndarray) -> dict:
    """비교 대상 (모델 없이)."""
    y = to_class(fs.label[idx])
    days = np.unique(fs.date[idx])
    adx_sig = (fs.raw["adx"][idx] > config.BACKTEST.adx_rule_threshold) & \
              (fs.raw["plus_di"][idx] > fs.raw["minus_di"][idx])
    always = np.ones(len(idx), dtype=bool)
    ref = {}
    for name, sig in (("adx_rule", adx_sig), ("always_buy", always)):
        r = {"precision_buy": float(np.mean(y[sig] == 2)) if sig.any() else float("nan"),
             "macro_f1": float("nan"), "buy_rate": float(sig.mean())}
        r.update({f"bt_{k}": v for k, v in backtest(fs.date[idx], fs.exit_ret[idx], sig, days).items()})
        ref[name] = r
    bh = buy_hold(fs, "SPY", days[0], days[-1])
    ref["buy_hold_spy"] = {"precision_buy": float("nan"), "macro_f1": float("nan"), "buy_rate": 1.0,
                           "bt_total_return": bh["total_return"], "bt_max_drawdown": bh["max_drawdown"]}
    return ref


# ── LightGBM ─────────────────────────────────────────────────────────
def fit_lightgbm(fs, fold: splits.Fold, seed: int = config.TRAIN.seed):
    import lightgbm as lgb
    Xtr, ytr = features.tabular(fs, fold.train), to_class(fs.label[fold.train])
    Xva, yva = features.tabular(fs, fold.val), to_class(fs.label[fold.val])
    w = _class_weights(ytr)[ytr]
    clf = lgb.LGBMClassifier(objective="multiclass", n_estimators=2000, learning_rate=0.03,
                             num_leaves=63, min_child_samples=200, subsample=0.8, subsample_freq=1,
                             colsample_bytree=0.8, reg_lambda=1.0, random_state=seed, verbose=-1)
    clf.fit(Xtr, ytr, sample_weight=w, eval_set=[(Xva, yva)],
            callbacks=[lgb.early_stopping(100, verbose=False)])
    return clf


def predict_lightgbm(clf, fs, idx) -> np.ndarray:
    return clf.predict_proba(features.tabular(fs, idx))


# ── FCN (PyTorch) ────────────────────────────────────────────────────
def _class_weights(y_cls: np.ndarray) -> np.ndarray:
    cnt = np.bincount(y_cls, minlength=3).astype(np.float64)
    w = cnt.sum() / (3.0 * np.maximum(cnt, 1.0))
    return w.astype(np.float32)


class GpuWindows:
    """정규화한 피처 전체를 GPU 에 올려 두고 인덱스로 창을 꺼낸다 (데이터 로더 없이 빠르게)."""

    def __init__(self, fs: features.FeatureSet, norm: features.Norm, device):
        z = features._z
        self.D = torch.from_numpy(z(fs.D, norm.d_mean, norm.d_std)).to(device)
        self.W = torch.from_numpy(z(fs.W, norm.w_mean, norm.w_std)).to(device)
        self.S = torch.from_numpy(z(fs.S, norm.s_mean, norm.s_std)).to(device)
        self.widx = torch.from_numpy(fs.widx).to(device)
        self.offs = torch.arange(-config.FEATURES.daily_window + 1, 1, device=device)
        self.device = device

    def batch(self, idx: np.ndarray):
        i = torch.from_numpy(np.asarray(idx)).to(self.device)
        return self.D[i[:, None] + self.offs], self.W[self.widx[i]], self.S[i]


@torch.no_grad()
def predict_torch(model: nn.Module, gw: GpuWindows, idx: np.ndarray, bs: int = 8192) -> np.ndarray:
    model.eval()
    out = []
    for s in range(0, len(idx), bs):
        out.append(model(*gw.batch(idx[s:s + bs])).float().cpu().numpy())
    return np.concatenate(out) if out else np.zeros((0, 3), np.float32)


def fit_torch(kind: str, fs, gw: GpuWindows, fold: splits.Fold, p: config.TrainParams = config.TRAIN,
              max_epochs: int | None = None, log=print) -> nn.Module:
    torch.manual_seed(p.seed)
    rng = np.random.default_rng(p.seed)
    model = models.MODELS[kind](len(features.DAILY), len(features.WEEKLY), len(features.STATIC),
                                dropout=p.dropout).to(gw.device)
    opt = torch.optim.AdamW(model.parameters(), lr=p.lr, weight_decay=p.weight_decay)
    ytr = to_class(fs.label[fold.train])
    loss_fn = nn.CrossEntropyLoss(weight=torch.from_numpy(_class_weights(ytr)).to(gw.device))
    yva = to_class(fs.label[fold.val])
    ytr_t = torch.from_numpy(ytr).to(gw.device)
    best, best_state, bad = -1.0, None, 0
    for ep in range(max_epochs or p.max_epochs):
        model.train()
        perm = rng.permutation(len(fold.train))
        t = time.time()
        tot = 0.0
        for s in range(0, len(perm), p.batch_size):
            b = perm[s:s + p.batch_size]
            xd, xw, xs = gw.batch(fold.train[b])
            loss = loss_fn(model.logits(xd, xw, xs), ytr_t[torch.from_numpy(b).to(gw.device)])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            tot += loss.item() * len(b)
        f1 = classification_metrics(yva, predict_torch(model, gw, fold.val).argmax(1))["macro_f1"]
        log(f"    {kind} ep{ep + 1:02d} loss {tot / len(perm):.4f} val_macroF1 {f1:.4f} ({time.time() - t:.0f}s)")
        if f1 > best + 1e-4:
            best, bad = f1, 0
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= p.patience:
                break
    model.load_state_dict(best_state)
    model.eval()
    return model


# ── 워크포워드 전체 ──────────────────────────────────────────────────
MODEL_KINDS = ("lightgbm", "fcn_single", "fcn_multi")


@dataclass
class RunResult:
    rows: list          # 표 한 줄씩: {fold, model, ...지표}
    params: dict
    preds: pd.DataFrame | None = None   # 테스트 구간 예측 (ticker, date, fold, model, p_down, p_flat, p_up)

    def table(self) -> pd.DataFrame:
        return pd.DataFrame(self.rows)


def walk_forward(fs: features.FeatureSet, kinds=MODEL_KINDS, years: list[int] | None = None,
                 max_epochs: int | None = None, device=None, log=print) -> RunResult:
    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    folds = splits.walk_forward(fs.date, fs.sample_index)
    if years:
        folds = [f for f in folds if int(f.name[-4:]) in years]
    rows, preds = [], []
    for fold in folds:
        log(f"[{fold.name}] train {len(fold.train):,} val {len(fold.val):,} test {len(fold.test):,}")
        for name, r in reference_rows(fs, fold.test).items():
            rows.append({"fold": fold.name, "model": name, **r})
        norm = features.Norm.fit(fs, fold.train)
        gw = None
        for kind in kinds:
            t = time.time()
            if kind == "lightgbm":
                clf = fit_lightgbm(fs, fold)
                prob = predict_lightgbm(clf, fs, fold.test)
            else:
                gw = gw or GpuWindows(fs, norm, device)
                m = fit_torch(kind, fs, gw, fold, max_epochs=max_epochs, log=log)
                prob = predict_torch(m, gw, fold.test)
            preds.append(pd.DataFrame({"ticker": fs.ticker[fold.test], "date": fs.date[fold.test],
                                       "fold": fold.name, "model": kind, "p_down": prob[:, 0],
                                       "p_flat": prob[:, 1], "p_up": prob[:, 2]}))
            r = evaluate(fs, fold.test, prob.argmax(1))
            rows.append({"fold": fold.name, "model": kind, **r, "train_sec": round(time.time() - t, 1)})
            log(f"  {kind:10s} precision_buy {r['precision_buy']:.3f} macroF1 {r['macro_f1']:.3f} "
                f"ret {r['bt_total_return']:+.1%} mdd {r['bt_max_drawdown']:.1%}")
        del gw
        if device == "cuda":
            torch.cuda.empty_cache()
    return RunResult(rows, config.model_params(), pd.concat(preds, ignore_index=True) if preds else None)


def summarize(table: pd.DataFrame) -> pd.DataFrame:
    """모델별 평균 (테스트 해 평균)과 해별 수익률 합성."""
    cols = ["precision_buy", "macro_f1", "buy_rate", "bt_n_trades", "bt_avg_net_per_trade",
            "bt_total_return", "bt_max_drawdown"]
    cols = [c for c in cols if c in table]
    g = table.groupby("model", sort=False)
    out = g[cols].mean(numeric_only=True)
    out["bt_compound_return"] = g["bt_total_return"].apply(lambda r: float(np.prod(1 + r.dropna()) - 1))
    out["bt_worst_mdd"] = g["bt_max_drawdown"].min()
    out["years"] = g.size()
    return out


def report_markdown(res: RunResult, title: str) -> str:
    t = res.table()
    s = summarize(t)
    pct = lambda v: "—" if pd.isna(v) else f"{v:+.1%}"
    num = lambda v, d=3: "—" if pd.isna(v) else f"{v:.{d}f}"
    lines = [f"# {title}", "",
             f"- 데이터셋 {res.params['dataset_version']}, 모델 {res.params['model_version']}",
             f"- 라벨: +{res.params['labels']['k']}ATR / −{res.params['labels']['m']}ATR / {res.params['labels']['horizon']}일",
             f"- 워크포워드: 테스트 한 해씩, purge {res.params['split']['purge_days']}일 + embargo {res.params['split']['embargo_days']}일",
             f"- 왕복 비용 {res.params['backtest']['cost_bps_round_trip']:.0f}bp", "",
             "## 모델별 평균 (테스트 해 평균, 누적수익은 해별 합성)", "",
             "| 모델 | 매수 정밀도 | macro-F1 | 매수 비율 | 거래당 순수익 | 해 평균 수익 | 누적 수익 | 최악 MDD |",
             "|---|---|---|---|---|---|---|---|"]
    for m, r in s.iterrows():
        lines.append(f"| {m} | {num(r.get('precision_buy'))} | {num(r.get('macro_f1'))} | {num(r.get('buy_rate'), 2)} | "
                     f"{pct(r.get('bt_avg_net_per_trade'))} | {pct(r.get('bt_total_return'))} | "
                     f"{pct(r.get('bt_compound_return'))} | {pct(r.get('bt_worst_mdd'))} |")
    lines += ["", "## 해별", "", "| 해 | 모델 | 매수 정밀도 | macro-F1 | 수익 | MDD |", "|---|---|---|---|---|---|"]
    for _, r in t.iterrows():
        lines.append(f"| {r['fold'][-4:]} | {r['model']} | {num(r.get('precision_buy'))} | {num(r.get('macro_f1'))} | "
                     f"{pct(r.get('bt_total_return'))} | {pct(r.get('bt_max_drawdown'))} |")
    lines += ["", "백테스트는 진입일 기준 근사(자본 N칸, 하루 한 칸). 실제 체결·세금·배당 재투자는 반영하지 않는다.", ""]
    return "\n".join(lines)


def save_report(res: RunResult, path_md, path_json, title: str):
    path_md.write_text(report_markdown(res, title), encoding="utf-8")
    path_json.write_text(json.dumps({"params": res.params, "rows": res.rows}, ensure_ascii=False, indent=1,
                                    default=float), encoding="utf-8")


def pick_export_kind(table: pd.DataFrame) -> str:
    """내보낼 모델: 딥러닝 두 가지 중 테스트 해 평균 macro-F1 이 높은 쪽 (ONNX 서빙은 PyTorch 모델만)."""
    s = table[table["model"].isin(["fcn_single", "fcn_multi"])].groupby("model")["macro_f1"].mean()
    return str(s.idxmax())


def run_stage2(ds: pd.DataFrame, years: list[int] | None = None, max_epochs: int | None = None,
               export_kind: str | None = "auto", out_dir=None, log=print,
               earnings: pd.DataFrame | None = None) -> dict:
    """워크포워드 비교 → 성적표 저장 → 최종 모델 내보내기."""
    from . import export
    out_dir = out_dir or config.artifacts_dir()
    v = export.version()
    fs = features.build(ds, earnings=earnings)
    res = walk_forward(fs, years=years, max_epochs=max_epochs, log=log)
    save_report(res, out_dir / f"report_{v}.md", out_dir / f"report_{v}.json",
                f"2단계 베이스라인 성적표 ({v})")
    if res.preds is not None:   # 손실 분석용 (data/ 아래, 커밋하지 않음)
        res.preds.to_parquet(config.models_dir() / f"oos_{v}.parquet", index=False)
    log(summarize(res.table()).round(4).to_string())
    out = {"report": str(out_dir / f"report_{v}.md")}
    if export_kind:
        kind = pick_export_kind(res.table()) if export_kind == "auto" else export_kind
        out["export"] = export.run(ds, kind, max_epochs=max_epochs, out_dir=out_dir, log=log, earnings=earnings)
    return out
