"""stockml — 투자 대가 토론 × 딥러닝 타점 분류 프로젝트의 학습용 Python 패키지.

1단계(데이터): 수집(Tiingo·EDGAR·FRED) → 품질 검사 → 지표 → 트리플 배리어 라벨 → 버전 붙은 Parquet.
지표·라벨 공식은 ml/SPEC.md 에 고정되어 있고, 3단계 TypeScript 서빙 코드가 같은 공식을 따른다.
"""

__version__ = "0.1.0"
