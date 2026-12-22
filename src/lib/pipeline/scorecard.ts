/**
 * 성적표 = 6단계 포워드 테스트의 기본 표. 결과가 확정된 예측(10거래일 경과)을 비교 대상별로 모은다.
 *
 * 비교 대상 (판단 기준은 docs/DECISIONS.md '6단계 포워드 테스트'에 미리 적어 둔다)
 *  - 딥러닝 상위 4          : 그날 후보 중 dl_top
 *  - 에이전트 매수           : 토론 점수 > 0 인 후보 (딥러닝 상위·무작위 모두)
 *  - 둘 다 동의              : dl_top 이면서 토론 점수 > 0
 *  - 무작위 4                : 그날 무작위로 뽑은 후보 (에이전트 효과를 재는 기준)
 *  - 무작위 중 에이전트 매수 : 무작위 후보 중 토론 점수 > 0 (딥러닝 도움 없이 에이전트만)
 *  - 기술적 분석 매수·관망  : 그날 기술적 분석 추천(미국) 중 신호가 매수 / 관망인 종목
 *  - 종합·기술적 분석 둘 다 매수 : '지금 진입'이면서 기술적 분석도 매수
 *  - ADX 추세 규칙           : ADX > 25 이고 +DI > −DI
 *  - 진입 판단 '지금 진입'   : verdict.ts 판정 (실시간 가격 조정 전)
 *  - SPY                     : SPY 한 종목을 같은 규칙으로 (시장 보유 대용)
 *  - 전체 종목 (기준선)      : 113종목 전부 = 매일 전부 매수
 *
 * 숫자
 *  - hitRate     : 목표가(+2ATR)에 먼저 닿은 비율, ci = 윌슨 95% 구간
 *  - avgReturn   : 평균 청산 수익률 (비용 전), netReturn = 왕복 비용 20bp 를 뺀 값
 *  - excessHit / excessReturn : 같은 날 전체 종목 평균을 뺀 값의 평균 (그날 시장 분위기를 걷어 낸다)
 *  - days        : 표본이 나온 거래일 수
 */
export interface ScoreRow {
  date: string; ticker: string
  label: number; exitReturn: number
  source: string | null      // dl_top | random | null(후보 아님)
  score: number | null       // 토론 점수 (토론 안 했으면 null)
  adxRule: boolean
  verdict?: string | null    // enter | wait | avoid (판단 전 기록은 null)
  discover?: boolean         // 그날 발굴(오늘의 추천) 미국 종목이었는지 (토론 여부와 무관)
  techSignal?: string | null // 그날 종가로 만든 기술적 분석 신호 (추천에 없었으면 null)
}

export interface ScoreLine {
  key: string; name: string; n: number; days: number
  hitRate: number | null; ci: [number, number] | null
  avgReturn: number | null; netReturn: number | null
  excessHit: number | null; excessReturn: number | null
}

/** 왕복 비용 (ml/SPEC.md 백테스트와 같다) */
export const COST = 0.002
/** 판단에 필요한 최소 표본 — 거래일 60일(약 3개월) */
export const MIN_DAYS = 60

const techBuy = (r: ScoreRow) => r.techSignal === 'buy' || r.techSignal === 'strong_buy'

export const GROUPS: { key: string; name: string; test: (r: ScoreRow) => boolean }[] = [
  { key: 'verdict_enter', name: "진입 판단 '지금 진입'", test: (r) => r.verdict === 'enter' },
  { key: 'dl_top', name: '딥러닝 상위 4', test: (r) => r.source === 'dl_top' },
  // 발굴 종목 토론이 섞이지 않게 포워드 테스트 후보(딥러닝 상위·무작위)만 본다
  { key: 'agent_buy', name: '에이전트 매수 (점수 > 0)', test: (r) => (r.source === 'dl_top' || r.source === 'random') && r.score !== null && r.score > 0 },
  { key: 'both', name: '둘 다 동의', test: (r) => r.source === 'dl_top' && r.score !== null && r.score > 0 },
  { key: 'random', name: '무작위 4', test: (r) => r.source === 'random' },
  { key: 'random_agent', name: '무작위 중 에이전트 매수', test: (r) => r.source === 'random' && r.score !== null && r.score > 0 },
  { key: 'discover', name: '기술적 분석 추천 종목', test: (r) => r.discover === true },
  { key: 'discover_agent', name: '기술적 분석 추천 중 에이전트 매수', test: (r) => r.discover === true && r.score !== null && r.score > 0 },
  { key: 'tech_buy', name: '기술적 분석 매수', test: techBuy },
  { key: 'tech_watch', name: '기술적 분석 관망', test: (r) => r.techSignal === 'watch' },
  { key: 'enter_tech_buy', name: "'지금 진입' + 기술적 분석 매수", test: (r) => r.verdict === 'enter' && techBuy(r) },
  { key: 'adx', name: 'ADX 추세 규칙', test: (r) => r.adxRule },
  { key: 'spy', name: 'SPY (같은 규칙)', test: (r) => r.ticker === 'SPY' },
  { key: 'all', name: '전체 종목 (기준선)', test: () => true },
]

export interface TechRow { asOf: string | null; ticker: string; signal: string }
/**
 * 기술적 분석 추천 → 'YYYY-MM-DD|티커' 별 신호. asOf 는 신호를 만든 종가의 날짜라 예측일과 그대로 맞는다.
 * 주말처럼 같은 종가로 여러 번 만들었으면 처음 것을 쓴다 (rows 는 만든 순서).
 */
export function techSignals(rows: TechRow[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of rows) {
    const k = `${r.asOf}|${r.ticker.toUpperCase().replace('-', '.')}`
    if (r.asOf && !out.has(k)) out.set(k, r.signal)
  }
  return out
}

/** 윌슨 95% 구간 */
export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null
  const p = k / n
  const d = 1 + (z * z) / n
  const c = p + (z * z) / (2 * n)
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)]
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)

export function scorecard(rows: ScoreRow[]): ScoreLine[] {
  // 날짜별 전체 종목 평균 (같은 날 기준선)
  const base = new Map<string, { hit: number; ret: number }>()
  const byDate = new Map<string, ScoreRow[]>()
  for (const r of rows) (byDate.get(r.date) ?? byDate.set(r.date, []).get(r.date)!).push(r)
  for (const [d, rs] of byDate) {
    base.set(d, { hit: rs.filter((r) => r.label === 1).length / rs.length, ret: mean(rs.map((r) => r.exitReturn))! })
  }
  return GROUPS.map(({ key, name, test }) => {
    const g = rows.filter(test)
    const n = g.length
    const k = g.filter((r) => r.label === 1).length
    const avg = mean(g.map((r) => r.exitReturn))
    return {
      key, name, n,
      days: new Set(g.map((r) => r.date)).size,
      hitRate: n ? k / n : null,
      ci: wilson(k, n),
      avgReturn: avg,
      netReturn: avg === null ? null : avg - COST,
      excessHit: mean(g.map((r) => (r.label === 1 ? 1 : 0) - base.get(r.date)!.hit)),
      excessReturn: mean(g.map((r) => r.exitReturn - base.get(r.date)!.ret)),
    }
  })
}

/** 판단 가능 여부: 거래일 MIN_DAYS 이상 쌓였는가 */
export const enoughDays = (l: Pick<ScoreLine, 'days'>) => l.days >= MIN_DAYS
