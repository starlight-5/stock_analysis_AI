"""notebooks/01_data.ipynb, 02_train.ipynb 를 만든다. 노트북을 손으로 고치지 말고 이 파일을 고친 뒤 다시 실행한다.

    python scripts/make_notebook.py
"""
import json
from pathlib import Path

CELLS = [
    ("md", """# 01 · 데이터 노트북 (1단계)

Tiingo 일봉(약 113종목, 15년) · FRED 거시 · SEC EDGAR 재무 → 품질 검사 → 지표 → 트리플 배리어 라벨 → 버전 붙은 Parquet.

**순서**
1. 왼쪽 🔑 Secrets 에 `TIINGO_API_KEY`, `FRED_API_KEY`, `SEC_USER_AGENT`(예: `이름 이메일`) 등록, 노트북 접근 허용
2. 셀을 위에서부터 실행. Tiingo 는 시간당 45회로 제한돼 **약 3시간** 걸린다.
   - `WAIT=True`: 셀 하나가 3시간 동안 기다리며 끝까지 받는다 (브라우저를 열어 둘 것)
   - `WAIT=False`: 45개 받고 멈춘다 → 1시간 뒤 같은 셀을 다시 실행 (받은 종목은 건너뜀)
3. 받은 원본·결과는 Google Drive `MyDrive/stockml/data` 에 저장된다. 세션이 끊겨도 이어서 할 수 있다.

> Tiingo 무료 데이터는 개인 내부 사용만 가능하다. 이 Drive 폴더를 다른 사람과 공유하지 말 것."""),
    ("code", """# 1) Drive 마운트 + 저장소 받기 + 설치
from google.colab import drive
drive.mount('/content/drive')

REPO = 'https://github.com/starlight-5/stock_analysis_AI.git'
BRANCH = 'feat/ml-data-pipeline'   # master 에 합친 뒤에는 'master'
import os, subprocess
if not os.path.exists('/content/stock_analysis_AI'):
    subprocess.run(['git', 'clone', '-b', BRANCH, REPO, '/content/stock_analysis_AI'], check=True)
else:
    subprocess.run(['git', '-C', '/content/stock_analysis_AI', 'pull'], check=True)
%pip install -q -e /content/stock_analysis_AI/ml[crosscheck]"""),
    ("code", """# 2) 키와 저장 위치 (키는 Colab Secrets 에서만 읽는다 — 노트북에 직접 적지 말 것)
import os
from google.colab import userdata
for k in ('TIINGO_API_KEY', 'FRED_API_KEY', 'SEC_USER_AGENT'):
    os.environ[k] = userdata.get(k)
os.environ['STOCKML_DATA_DIR'] = '/content/drive/MyDrive/stockml/data'

import importlib, stockml
from stockml import config, universe
print('데이터 위치:', config.data_dir())
print('종목 수:', len(universe.all_tickers()))"""),
    ("code", """# 3) Tiingo 일봉 (약 3시간, 이어받기 가능)
from stockml.collect import tiingo
WAIT = True
result = tiingo.collect(universe.all_tickers(), wait=WAIT)
print('남은 종목:', result['remaining'])
print('실패:', result['failed'])
print(f"최근 1시간 호출 {result['used_last_hour']}회, 24시간 {result['used_last_day']}회")"""),
    ("code", """# 4) FRED 거시 (DGS10, VIXCLS)
from stockml.collect import fred
macro = fred.collect()
macro.tail()"""),
    ("code", """# 5) SEC EDGAR 재무 (ETF 제외, 종목당 1회, 캐시됨)
from stockml.collect import edgar
facts_long = edgar.collect(universe.all_tickers())
facts_long.groupby('item').size()"""),
    ("code", """# 6) 합치기 → 품질 검사 → 지표 → 라벨 → 저장
from stockml import dataset
prices = tiingo.load_all()
ds, missing = dataset.build(prices, fred.load(), edgar.load_long())
manifest = dataset.save(ds, missing)
manifest['tag'], manifest['rows'], manifest['label_counts'], manifest['quality_totals']"""),
    ("code", """# 7) 품질 검사 리포트 보기
from IPython.display import HTML, display
display(HTML((config.processed_dir() / f"quality_report_{manifest['tag']}.html").read_text(encoding='utf-8')))"""),
    ("code", """# 8) (선택) yfinance 대조 — 15종목, 일간 수익률 차이 > 1% 인 날의 비율
from stockml import quality
check = ['SPY', 'AAPL', 'MSFT', 'BRK.B', 'JPM', 'XOM', 'NVDA', 'GOOGL', 'KO', 'PG', 'TSLA', 'XLK', 'XLRE', 'PLTR', 'GE']
cc = quality.crosscheck_yfinance(ds, check)
cc.to_csv(config.processed_dir() / f"crosscheck_yfinance_{manifest['tag']}.csv", index=False)
cc.sort_values('share_days_diff_gt_tol', ascending=False)"""),
    ("code", """# 9) 간단한 확인: 종목별 라벨 분포, 결측 비율
import pandas as pd
print(ds.groupby('is_etf')['label'].value_counts(normalize=True).unstack().round(3))
print(ds[['rsi', 'atr', 'adx', 'us10y', 'vix', 'per', 'roe']].isna().mean().round(3))"""),
]


TRAIN_CELLS = [
    ("md", """# 02 · 딥러닝 베이스라인 (2단계)

1단계 데이터셋으로 세 모델을 워크포워드(테스트 한 해씩, purge 10일 + embargo 5일)로 비교하고, 최종 모델을 ONNX 로 내보낸다.

| 모델 | 입력 |
|---|---|
| LightGBM | 오늘 피처 + 최근 수익률 요약 (40개) |
| FCN 단일 주기 | 일봉 60일 × 12 + 정적 16 |
| FCN 다중 주기 + gate | 일봉 60일 × 12, 주봉 52주 × 4 + 정적 16 (재무·거시 7, 시장 국면 5, 실적 발표일 4) |

비교 대상: SPY 단순 보유, 모든 날 매수, ADX 규칙(ADX>25, +DI>−DI). 지표: 매수 정밀도, macro-F1, 비용(왕복 0.2%) 차감 수익, 최대 낙폭.

**순서**: 런타임 → 런타임 유형 변경 → GPU 선택 후 위에서부터 실행 (A100 기준 약 20분).
결과는 Drive `MyDrive/stockml/data/artifacts` 에 저장된다. 그 안의 `model_*.onnx`, `norm_*.json`, `golden_*.json`, `report_*.md` 를 저장소 `ml/artifacts/` 에 넣어 커밋한다 (원본 가격은 들어 있지 않다)."""),
    ("code", """# 1) Drive 마운트 + 저장소 받기 + 설치
from google.colab import drive
drive.mount('/content/drive')

REPO = 'https://github.com/starlight-5/stock_analysis_AI.git'
BRANCH = 'feat/ml-data-pipeline'   # master 에 합친 뒤에는 'master'
import os, subprocess
if not os.path.exists('/content/stock_analysis_AI'):
    subprocess.run(['git', 'clone', '-b', BRANCH, REPO, '/content/stock_analysis_AI'], check=True)
else:
    subprocess.run(['git', '-C', '/content/stock_analysis_AI', 'pull'], check=True)
%pip install -q -e /content/stock_analysis_AI/ml[train]"""),
    ("code", """# 2) 데이터 위치 + GPU 확인
import os, torch
os.environ['STOCKML_DATA_DIR'] = '/content/drive/MyDrive/stockml/data'
from pathlib import Path
from stockml import config, dataset, train
OUT = Path(config.data_dir()) / 'artifacts'
OUT.mkdir(parents=True, exist_ok=True)
print('GPU:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else '없음 (CPU 는 매우 느림)')
ds = dataset.load_latest()
print(len(ds), '행', ds['date'].min().date(), '~', ds['date'].max().date())

# 실적 발표일 (SEC EDGAR 8-K Item 2.02). 처음 한 번 약 5분, 이후 Drive 캐시 사용
from google.colab import userdata
os.environ['SEC_USER_AGENT'] = userdata.get('SEC_USER_AGENT')
from stockml.collect import earnings
ev = earnings.load_or_collect(ds)
print('실적 공시', len(ev), '건')"""),
    ("code", """# 3) 빠른 확인 (2024년 한 해, 2 에폭) — 코드가 도는지만 본다
import warnings; warnings.filterwarnings('ignore')
quick = train.run_stage2(ds, years=[2024], max_epochs=2, export_kind=None, out_dir=Path('/content/quick'), earnings=ev)"""),
    ("code", """# 4) 전체 워크포워드 + 최종 모델 내보내기
out = train.run_stage2(ds, out_dir=OUT, earnings=ev)
out['export']['model_kind'], out['export']['val_metrics'], out['export']['onnx_vs_torch_max_abs_diff']"""),
    ("code", """# 5) 성적표 보기
from IPython.display import Markdown, display
display(Markdown(Path(out['report']).read_text(encoding='utf-8')))"""),
]


def write_notebook(cells, name: str, gpu: bool = False) -> None:
    nb = {
        "nbformat": 4, "nbformat_minor": 5,
        "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3"},
                     "language_info": {"name": "python"}, "colab": {"provenance": []}},
        "cells": [],
    }
    if gpu:
        nb["metadata"]["colab"]["gpuType"] = "A100"
        nb["metadata"]["accelerator"] = "GPU"
    for i, (kind, src) in enumerate(cells):
        cell = {"cell_type": "markdown" if kind == "md" else "code", "id": f"c{i:02d}",
                "metadata": {}, "source": src.splitlines(keepends=True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        nb["cells"].append(cell)
    out = Path(__file__).resolve().parent.parent / "notebooks" / name
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("wrote", out)


def main():
    write_notebook(CELLS, "01_data.ipynb")
    write_notebook(TRAIN_CELLS, "02_train.ipynb", gpu=True)


if __name__ == "__main__":
    main()
