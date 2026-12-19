"""경로·버전·파라미터를 한곳에 모은다. 값을 바꾸면 DATASET_VERSION 도 올린다."""
from __future__ import annotations

import os
from dataclasses import dataclass, asdict
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parent.parent

# 데이터셋 버전. 지표·라벨 파라미터나 공식이 바뀌면 v2, v3 ... 로 올린다.
DATASET_VERSION = "v1"

# 수집 기간: 약 15년
HISTORY_START = "2011-01-01"


@dataclass(frozen=True)
class IndicatorParams:
    rsi_period: int = 14
    atr_period: int = 14
    adx_period: int = 14


@dataclass(frozen=True)
class LabelParams:
    """트리플 배리어: 목표가 +k×ATR, 손절가 −m×ATR, 최대 N 거래일."""
    k: float = 2.0
    m: float = 1.0
    horizon: int = 10


@dataclass(frozen=True)
class QualityParams:
    max_abs_daily_return: float = 0.40


@dataclass(frozen=True)
class TiingoParams:
    # 무료 플랜 시간당 50회 → 두 실행이 겹쳐도 넘지 않게 45회로 제한
    calls_per_hour: int = 45
    calls_per_day: int = 1000


@dataclass(frozen=True)
class FeatureParams:
    """모델 입력 창. 바꾸면 MODEL_VERSION 을 올린다 (공식은 SPEC.md '모델 입력')."""
    daily_window: int = 60     # 일봉 60일
    weekly_window: int = 52    # 주봉 52주 (마지막 칸은 t 가 속한 주의 t까지 부분 주)
    vol_lookback: int = 20     # 거래량 비율·OBV 기울기 기간


@dataclass(frozen=True)
class SplitParams:
    """워크포워드: 테스트 = 한 해씩. 학습은 그 앞 전부(확장 창)."""
    first_test_year: int = 2019
    val_years: int = 1          # 학습 끝 1년을 조기 종료용 검증에 쓴다
    purge_days: int = 10        # 라벨 기간(N) 만큼 — 학습 라벨이 테스트 구간 가격을 보지 않게
    embargo_days: int = 5       # 추가 여유


@dataclass(frozen=True)
class TrainParams:
    batch_size: int = 1024
    lr: float = 1e-3
    weight_decay: float = 1e-4
    max_epochs: int = 20
    patience: int = 3           # 검증 macro-F1 이 이만큼 안 오르면 멈춤
    dropout: float = 0.2
    seed: int = 42


@dataclass(frozen=True)
class BacktestParams:
    cost_bps_round_trip: float = 20.0   # 왕복 거래 비용 0.2% (수수료 + 슬리피지 가정)
    adx_rule_threshold: float = 25.0    # 비교용 ADX 규칙: ADX > 25 이고 +DI > −DI 이면 매수


INDICATORS = IndicatorParams()
LABELS = LabelParams()
QUALITY = QualityParams()
TIINGO = TiingoParams()
FEATURES = FeatureParams()
SPLIT = SplitParams()
TRAIN = TrainParams()
BACKTEST = BacktestParams()

# 모델 버전. 피처 공식·창 길이·구조가 바뀌면 올린다. 내보내는 파일 이름은 {DATASET_VERSION}_{MODEL_VERSION}.
MODEL_VERSION = "m2"   # m2: 시장 국면 5개 + 실적 발표일 4개 정적 피처 추가


def all_params() -> dict:
    return {
        "indicators": asdict(INDICATORS),
        "labels": asdict(LABELS),
        "quality": asdict(QUALITY),
        "history_start": HISTORY_START,
    }


def model_params() -> dict:
    return {
        "dataset_version": DATASET_VERSION,
        "model_version": MODEL_VERSION,
        "features": asdict(FEATURES),
        "split": asdict(SPLIT),
        "train": asdict(TRAIN),
        "backtest": asdict(BACKTEST),
        "labels": asdict(LABELS),
    }


def load_env() -> None:
    """ml/.env.local → 환경 변수. 이미 설정된 값(예: Colab Secrets)은 덮어쓰지 않는다."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for name in (".env.local", ".env"):
        p = ML_ROOT / name
        if p.exists():
            load_dotenv(p, override=False)


def require_env(name: str) -> str:
    load_env()
    val = os.environ.get(name, "").strip()
    if not val:
        raise RuntimeError(
            f"환경 변수 {name} 가 비어 있습니다. ml/.env.local 또는 Colab Secrets 에 넣어 주세요."
        )
    return val


def data_dir() -> Path:
    load_env()
    d = Path(os.environ.get("STOCKML_DATA_DIR", ML_ROOT / "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def raw_dir(source: str) -> Path:
    d = data_dir() / "raw" / source
    d.mkdir(parents=True, exist_ok=True)
    return d


def processed_dir() -> Path:
    d = data_dir() / "processed"
    d.mkdir(parents=True, exist_ok=True)
    return d


def models_dir() -> Path:
    d = data_dir() / "models"
    d.mkdir(parents=True, exist_ok=True)
    return d


def artifacts_dir() -> Path:
    """서빙에 넘길 파일(ONNX·정규화 JSON·일치 테스트 정답). 원본 가격이 들어가지 않으므로 커밋할 수 있다."""
    d = ML_ROOT / "artifacts"
    d.mkdir(parents=True, exist_ok=True)
    return d
