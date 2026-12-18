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


INDICATORS = IndicatorParams()
LABELS = LabelParams()
QUALITY = QualityParams()
TIINGO = TiingoParams()


def all_params() -> dict:
    return {
        "indicators": asdict(INDICATORS),
        "labels": asdict(LABELS),
        "quality": asdict(QUALITY),
        "history_start": HISTORY_START,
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
