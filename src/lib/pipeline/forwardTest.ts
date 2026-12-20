/**
 * 6단계 포워드 테스트 — 시작 전에 정해 둔 판정 기준 (docs/DECISIONS.md 와 같다).
 * 결과를 보고 기준을 바꾸지 않도록 코드에 고정한다. 바꿀 때는 DECISIONS.md 에 이유를 남긴다.
 */
import { MIN_DAYS, type ScoreLine } from './scorecard'

export const FORWARD_TEST = {
  start: '2026-12-18',      // 첫 일일 실행
  decideOn: '2027-03-31',   // 거래일 60일 + 결과 확정 10거래일 뒤
  /** 같은 날 전체 종목 대비 목표 먼저 비율이 이만큼 높아야 '우위' */
  minExcessHit: 0.03,
  rule: "거래일 60일 이상 쌓인 뒤, 같은 날 전체 대비 목표 먼저 비율이 +3%p 이상이고 비용 후 평균 수익률이 SPY보다 높으면 '우위', 같은 날 전체 대비가 0 이하이면 '열위', 그 사이는 '차이 없음'으로 봅니다. 주 지표는 '지금 진입'이고, 에이전트 효과는 '무작위 중 에이전트 매수'와 '무작위 4'를 비교해 봅니다.",
} as const

export type Judgement = '표본 부족' | '우위' | '차이 없음' | '열위'

export function judge(line: ScoreLine, spy: ScoreLine | undefined): Judgement | null {
  if (line.key === 'all' || line.key === 'spy') return null
  if (line.days < MIN_DAYS || line.excessHit === null) return '표본 부족'
  if (line.excessHit <= 0) return '열위'
  const beatsSpy = spy?.netReturn == null || (line.netReturn !== null && line.netReturn > spy.netReturn)
  return line.excessHit >= FORWARD_TEST.minExcessHit && beatsSpy ? '우위' : '차이 없음'
}
