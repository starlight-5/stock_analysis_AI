# 피처·라벨 공식 명세 (학습-서빙 공통)

이 문서와 `stockml/indicators.py`, `stockml/labels.py` 가 기준이다. 3단계 TypeScript 서빙 코드는 이 공식을 그대로 옮기고,
Python 이 만든 정답 파일과 비교한다 (피처 소수점 6자리, 확률 4자리). 공식을 바꾸면 `config.DATASET_VERSION` 을 올린다.

> 기존 `src/lib/indicators.ts`(화면 표시용)와는 일부 다르다: ADX·DI 를 소수 1자리로 반올림하고,
> RSI 에서 평균 손실이 0일 때 RS=100 으로 둔다. 서빙용은 새 모듈로 만들고 기존 화면 코드는 건드리지 않는다.

## 입력
- Tiingo 일봉 수정주가 `adjOpen/adjHigh/adjLow/adjClose`, `adjVolume` (학습·서빙 모두 Tiingo).
- 배열은 날짜 오름차순, 인덱스 0 부터. 값이 없는 앞부분은 NaN(TS 에서는 `null`). 반올림하지 않는다.

## 지표 (기간 p = 14)
| 지표 | 정의 | 첫 값 인덱스 |
|---|---|---|
| TR | `max(H[i]-L[i], |H[i]-C[i-1]|, |L[i]-C[i-1]|)`, i ≥ 1 | 1 |
| ATR | 시드 = TR[1..p] 평균, 이후 `ATR = (ATR*(p-1) + TR[i]) / p` | p |
| RSI | 변화 d = C[i]-C[i-1]. 시드 평균 이득·손실 = d[1..p] 의 양수·음수 크기 평균, 이후 Wilder 평활. `RSI = 100 - 100/(1+G/L)`. L=0 이면 100 (G 도 0 이면 50) | p |
| +DM, −DM | up = H[i]-H[i-1], down = L[i-1]-L[i]. `+DM = up if up>down and up>0 else 0`, `−DM = down if down>up and down>0 else 0` | 1 |
| ±DI | Wilder 합: 시드 = [1..p] 합, 이후 `S = S - S/p + x`. `+DI = 100*S(+DM)/S(TR)` (S(TR)=0 이면 0) | p |
| DX | `100*|+DI − −DI| / (+DI + −DI)` (분모 0 이면 0) | p |
| ADX | 시드 = DX[p..2p-1] 평균, 이후 `(ADX*(p-1) + DX[i]) / p` | 2p−1 |
| OBV | OBV[0]=0, 종가 상승 +V, 하락 −V, 같으면 유지 | 0 |

OBV 절대값은 시작일에 따라 달라진다 → 모델 입력에는 변화량·정규화 값만 쓴다 (2단계에서 정의).

## 거시 (FRED)
`us10y` = DGS10, `vix` = VIXCLS. t일 행에는 **t일보다 앞선 날짜**의 가장 최근 값 (FRED 는 다음 날 공개).

## 재무 (SEC EDGAR, point-in-time)
- t일에는 **공시일 < t** 인 값만 쓴다. 같은 기간 값이 여러 번 공시되면 가장 먼저 공시된 값.
- 분기 흐름(순이익·매출·EPS): 기간 80~100일. 4분기 = 연간(350~380일) − 1~3분기.
- 회사가 바꿔 쓴 개념 이름(예: SalesRevenueNet → RevenueFromContract...)을 모두 모으고, 같은 기간·공시일이면 우선순위가 높은 개념.
- TTM = 끝나는 날짜가 연속인(첫·끝 간격 250~300일) 최근 4분기 합. 마지막 분기 말이 t 보다 200일 넘게 앞서면 NaN.
- 자본·주식수는 기준일이 t 보다 400일 넘게 앞서면 NaN (다중 클래스 주식 BRK.B·V 등은 주식수가 비어 PER 이 없다).
- `market_cap = 원주가 close × shares × (shares 기준일 다음 날 ~ t 의 splitFactor 곱)`
- `per = market_cap / ni_ttm` (ni_ttm ≤ 0 이면 NaN), `roe = ni_ttm / equity`, `ps = market_cap / revenue_ttm`

## 트리플 배리어 라벨 (k=2, m=1, N=10)
- 진입 t일 종가 C, 목표가 `U = C + k*ATR[t]`, 손절가 `D = C − m*ATR[t]`.
- j = 1..N 순서로 t+j 일 고가·저가 확인: 저가 ≤ D 이면 −1 (같은 날 고가 ≥ U 여도 −1, 보수적), 아니고 고가 ≥ U 이면 +1.
- N일 동안 둘 다 없으면 0. ATR 이 NaN 이거나 t+N 이 데이터 밖이면 라벨 없음.
- 청산가: +1 → 시가 ≥ U 면 시가 아니면 U / −1 → 시가 ≤ D 면 시가 아니면 D / 0 → C[t+N].
- 같은 코드로 5단계 `outcome`(N일 지난 예측의 실제 결과)을 기록한다.

## 품질 플래그 (행은 지우지 않음)
`q_big_move` |수정종가 일간 수익률| > 40%, `q_zero_volume` 거래량 0, `q_bad_ohlc` 결측·0 이하·고가<저가·시가/종가가 범위 밖,
날짜 누락 = SPY 거래일 중 그 종목 첫날~마지막날 사이에 없는 날.
