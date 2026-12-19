"""2단계: 워크포워드 비교 → 성적표 → 최종 모델 ONNX 내보내기.

    python scripts/train_baselines.py                 # 전체 (GPU 로 약 30분)
    python scripts/train_baselines.py --years 2024 --epochs 2 --out <임시 폴더>   # 빠른 확인

결과: ml/artifacts/ report·model(onnx)·norm·golden·meta (버전 {데이터셋}_{모델}).
"""
import argparse
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")

from stockml import config, dataset, train  # noqa: E402
from stockml.collect import earnings  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--years", type=int, nargs="*", help="테스트할 해만 (기본: 전부)")
    ap.add_argument("--epochs", type=int, help="최대 에폭 (기본: config.TRAIN.max_epochs)")
    ap.add_argument("--export", default="auto", help="auto | fcn_single | fcn_multi | none")
    ap.add_argument("--out", type=Path, help="결과 폴더 (기본: ml/artifacts)")
    a = ap.parse_args()
    ds = dataset.load_latest()
    ev = earnings.load_or_collect(ds)   # 실적 발표일 (없으면 EDGAR 에서 받음)
    out = train.run_stage2(ds, years=a.years, max_epochs=a.epochs,
                           export_kind=None if a.export == "none" else a.export,
                           out_dir=a.out or config.artifacts_dir(), earnings=ev)
    print(out["report"])


if __name__ == "__main__":
    main()
