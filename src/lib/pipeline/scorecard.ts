/**
 * 성적표: 결과가 확정된 예측(10거래일 경과)을 비교 대상별로 모은다. 6단계 포워드 테스트의 기본 표.
 *
 *  1. 딥러닝 상위   — 그날 후보 중 dl_top 4종목
 *  2. 에이전트 매수 — 토론 점수 > 0 인 후보 (딥러닝 상위·무작위 모두)
 *  3. 둘 다 동의    — dl_top 이면서 토론 점수 > 0
 *  4. ADX 규칙      — ADX > 25 이고 +DI > −DI (전체 113종목 중)
 *  5. 전체 종목     — 113종목 전부 (기준선)
 */
export interface ScoreRow {
  date: string; ticker: string
  label: number; exitReturn: number
  source: string | null      // dl_top | random | null(후보 아님)
  score: number | null       // 토론 점수 (토론 안 했으면 null)
  adxRule: boolean
}

export interface ScoreLine { key: string; name: string; n: number; hitRate: number | null; avgReturn: number | null }

export const GROUPS: { key: string; name: string; test: (r: ScoreRow) => boolean }[] = [
  { key: 'dl_top', name: '딥러닝 상위 4', test: (r) => r.source === 'dl_top' },
  { key: 'agent_buy', name: '에이전트 매수 (점수 > 0)', test: (r) => r.score !== null && r.score > 0 },
  { key: 'both', name: '둘 다 동의', test: (r) => r.source === 'dl_top' && r.score !== null && r.score > 0 },
  { key: 'adx', name: 'ADX 추세 규칙', test: (r) => r.adxRule },
  { key: 'all', name: '전체 종목 (기준선)', test: () => true },
]

export function scorecard(rows: ScoreRow[]): ScoreLine[] {
  return GROUPS.map(({ key, name, test }) => {
    const g = rows.filter(test)
    const n = g.length
    return {
      key, name, n,
      hitRate: n ? g.filter((r) => r.label === 1).length / n : null,
      avgReturn: n ? g.reduce((s, r) => s + r.exitReturn, 0) / n : null,
    }
  })
}
