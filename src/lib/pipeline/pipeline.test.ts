import { describe, expect, it } from 'vitest'
import { addDays, easternNow, isFinalRun, seededRandom, tradeDate } from './dates'
import { macroAsOf, valuation, type PriceLike } from './assemble'
import { tripleBarrier } from './outcome'
import { pickCandidates, pickDiscover, N_DISCOVER, type Prediction } from './predict'
import { GROUPS, techSignals } from './scorecard'
import { scorecard, wilson, COST, type ScoreRow } from './scorecard'
import { judge } from './forwardTest'
import { mailHtml } from './mail'

describe('거래일 계산', () => {
  it('동부 17시 전이면 전날, 주말이면 금요일', () => {
    expect(tradeDate(new Date('2026-12-21T22:10:00Z'))).toBe('2026-12-21') // 월 17:10 ET
    expect(tradeDate(new Date('2026-12-22T02:10:00Z'))).toBe('2026-12-21') // 월 21:10 ET
    expect(tradeDate(new Date('2026-12-21T15:00:00Z'))).toBe('2026-12-18') // 월 10시 ET → 금
    expect(tradeDate(new Date('2026-12-19T23:10:00Z'))).toBe('2026-12-18') // 토
  })
  it('마지막 예약 실행(UTC 05:10)부터 마무리 실행', () => {
    expect(isFinalRun('2026-12-21', new Date('2026-12-22T04:59:00Z'))).toBe(false)
    expect(isFinalRun('2026-12-21', new Date('2026-12-22T05:10:00Z'))).toBe(true)
    // 마지막 예약 실행도 같은 거래일을 다룬다 (겨울·여름)
    expect(tradeDate(new Date('2026-12-22T05:59:00Z'))).toBe('2026-12-21')
    expect(tradeDate(new Date('2026-07-02T05:59:00Z'))).toBe('2026-07-01')
  })
  it('서머타임', () => {
    expect(easternNow(new Date('2026-07-01T21:30:00Z'))).toEqual({ date: '2026-07-01', hour: 17 })
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('날짜 시드 난수는 같은 날 같은 값', () => {
    expect(seededRandom('2026-12-18')()).toBe(seededRandom('2026-12-18')())
    expect(seededRandom('2026-12-18')()).not.toBe(seededRandom('2026-12-19')())
  })
})

const bar = (date: string, close: number, extra: Partial<PriceLike> = {}): PriceLike =>
  ({ date, open: close, high: close, low: close, close, volume: 1, closeRaw: close, splitFactor: 1, ...extra })

describe('DB 행 → 입력', () => {
  it('거시 값은 그날보다 앞선 날짜 것', () => {
    const m = macroAsOf(['2026-01-02', '2026-01-05'], [{ date: '2026-01-02', vix: 10, us10y: 4 }, { date: '2026-01-01', vix: 9, us10y: 3 }])
    expect(m.vix).toEqual([9, 10])
  })
  it('분할 뒤 주식 수를 보정한 시가총액과 PER', () => {
    const prices = [bar('2026-01-02', 100), bar('2026-01-05', 50, { splitFactor: 2 })]
    const f = { niTtm: 10, revenueTtm: 100, epsTtm: 1, equity: 50, shares: 1, sharesEnd: '2026-01-02' }
    const v = valuation(prices, new Map(prices.map((p) => [p.date, { date: p.date, ...f }])))
    expect(v[1].mc).toBe(100) // 50 × 1주 × 2
    expect(v[1].per).toBe(10)
    expect(v[1].roe).toBe(0.2)
  })
})

describe('결과 확정 (트리플 배리어)', () => {
  const flat = (n: number) => Array.from({ length: n }, (_, i) => ({ open: 100, high: 100.5, low: 99.5, close: 100, i }))
  it('목표가 먼저, 갭 상승은 시가 체결', () => {
    const b = flat(11); b[3] = { ...b[3], open: 105, high: 106 }
    const o = tripleBarrier(b, 2)!
    expect(o).toMatchObject({ label: 1, hitDay: 3 })
    expect(o.exitReturn).toBeCloseTo(0.05, 12)
  })
  it('같은 날 둘 다 닿으면 손절', () => {
    const b = flat(11); b[2] = { ...b[2], high: 110, low: 90 }
    expect(tripleBarrier(b, 2)?.label).toBe(-1)
  })
  it('10일 동안 안 닿으면 시간 초과, 모자라면 대기', () => {
    expect(tripleBarrier(flat(11), 2)).toEqual({ label: 0, hitDay: 10, exitReturn: 0 })
    expect(tripleBarrier(flat(10), 2)).toBeNull()
  })
})

describe('후보·성적표·메일', () => {
  const p = (ticker: string, pUp: number, hold = false): Prediction => ({
    ticker, date: '2026-12-18', modelVersion: 'v1_m2', pUp, pFlat: 0, pDown: 0, hold, holdReason: hold ? 'x' : null, adxRule: false, close: 1, atr: 1,
  })
  it('보류 제외 상위 4 + 겹치지 않는 무작위 4', () => {
    const preds = [p('A', 0.9, true), ...'BCDEFGHIJKLM'.split('').map((t, i) => p(t, 0.5 - i * 0.01))]
    const c = pickCandidates(preds, '2026-12-18')
    expect(c.filter((x) => x.source === 'dl_top').map((x) => x.ticker)).toEqual(['B', 'C', 'D', 'E'])
    expect(new Set(c.map((x) => x.ticker)).size).toBe(8)
    expect(c.some((x) => x.ticker === 'A')).toBe(false)
    expect(pickCandidates(preds, '2026-12-18')).toEqual(c)
  })
  it('성적표 묶음', () => {
    const s = scorecard([
      { date: 'd', ticker: 'A', label: 1, exitReturn: 0.04, source: 'dl_top', score: 3, adxRule: false },
      { date: 'd', ticker: 'B', label: -1, exitReturn: -0.02, source: 'random', score: -2, adxRule: true },
    ])
    expect(s.find((x) => x.key === 'both')).toMatchObject({ n: 1, hitRate: 1 })
    expect(s.find((x) => x.key === 'all')).toMatchObject({ n: 2, hitRate: 0.5, avgReturn: 0.01, days: 1 })
    expect(s.find((x) => x.key === 'random')).toMatchObject({ n: 1, hitRate: 0 })
  })
  it('성적표: 같은 날 기준선 대비 초과, 비용, 신뢰구간', () => {
    const rows: ScoreRow[] = [
      // d1: 전체 목표 먼저 1/4, A 는 목표
      { date: 'd1', ticker: 'A', label: 1, exitReturn: 0.04, source: 'dl_top', score: 1, adxRule: false, verdict: 'enter' },
      { date: 'd1', ticker: 'B', label: -1, exitReturn: -0.02, source: null, score: null, adxRule: false },
      { date: 'd1', ticker: 'C', label: 0, exitReturn: 0, source: null, score: null, adxRule: false },
      { date: 'd1', ticker: 'SPY', label: 0, exitReturn: 0.01, source: null, score: null, adxRule: false },
      // d2: 전체 목표 먼저 2/2, A 도 목표 → 초과 0
      { date: 'd2', ticker: 'A', label: 1, exitReturn: 0.05, source: 'dl_top', score: 1, adxRule: false, verdict: 'enter' },
      { date: 'd2', ticker: 'B', label: 1, exitReturn: 0.03, source: null, score: null, adxRule: false },
    ]
    const s = scorecard(rows)
    const e = s.find((x) => x.key === 'verdict_enter')!
    expect(e).toMatchObject({ n: 2, days: 2, hitRate: 1 })
    expect(e.excessHit).toBeCloseTo((0.75 + 0) / 2)
    expect(e.netReturn).toBeCloseTo(0.045 - COST)
    expect(s.find((x) => x.key === 'spy')).toMatchObject({ n: 1 })
    expect(judge(e, s.find((x) => x.key === 'spy'))).toBe('표본 부족')
    const [lo, hi] = wilson(36, 100)!
    expect(lo).toBeCloseTo(0.27, 2); expect(hi).toBeCloseTo(0.457, 2)
    expect(wilson(0, 0)).toBeNull()
  })
  it('판정: 60일 이상이면 우위/차이 없음/열위', () => {
    const base = { key: 'x', name: 'x', n: 200, days: 60, hitRate: 0.4, ci: null, avgReturn: 0.01, netReturn: 0.008, excessHit: 0, excessReturn: 0 }
    const spy = { ...base, key: 'spy', netReturn: 0.002 }
    expect(judge({ ...base, excessHit: 0.05, excessReturn: 0.01 }, spy)).toBe('우위')
    expect(judge({ ...base, excessHit: 0.01, excessReturn: 0 }, spy)).toBe('차이 없음')
    expect(judge({ ...base, excessHit: -0.01, excessReturn: 0 }, spy)).toBe('열위')
    expect(judge({ ...base, key: 'all', excessHit: 0, excessReturn: 0 }, spy)).toBeNull()
  })
  it('메일 본문은 HTML 을 이스케이프한다', () => {
    const h = mailHtml({ date: '2026-12-18', candidates: [{ ticker: 'A', source: 'dl_top', pUp: 0.3, score: 2, summary: '<b>x</b>', hallucinationRate: 0 }], holds: [], scorecard: [], notes: [], adminUrl: null })
    expect(h).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
})

describe('발굴 종목 토론', () => {
  const p = (ticker: string, pUp: number, hold = false) => ({ ticker, pUp, hold })
  it('이미 후보인 종목·판단 보류는 빼고 상승 확률 순으로 최대 N개', () => {
    const preds = [p('A', 0.5), p('B', 0.4), p('C', 0.3, true), p('D', 0.2), ...'EFGHIJ'.split('').map((t, i) => p(t, 0.1 - i / 100))]
    const out = pickDiscover(preds, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'ZZZ'], ['A'])
    expect(out[0]).toEqual({ ticker: 'B', source: 'discover', rank: 1 })
    expect(out.map((x) => x.ticker)).not.toContain('C')
    expect(out.map((x) => x.ticker)).not.toContain('A')
    expect(out).toHaveLength(N_DISCOVER)
  })
  it('발굴 그룹은 토론 여부와 무관, 에이전트 매수 그룹에는 발굴 토론이 섞이지 않음', () => {
    const r = (o: Partial<ScoreRow>): ScoreRow => ({ date: '2026-12-21', ticker: 'X', label: 1, exitReturn: 0.01, source: null, score: null, adxRule: false, ...o })
    const g = (k: string) => GROUPS.find((x) => x.key === k)!.test
    expect(g('discover')(r({ discover: true }))).toBe(true)
    expect(g('discover_agent')(r({ discover: true, source: 'discover', score: 2 }))).toBe(true)
    expect(g('agent_buy')(r({ source: 'discover', score: 2 }))).toBe(false)
    expect(g('agent_buy')(r({ source: 'random', score: 2 }))).toBe(true)
  })
  it('기술적 분석 신호는 종가 날짜로 맞추고, 같은 종가면 처음 만든 신호를 쓴다', () => {
    const m = techSignals([
      { asOf: '2026-12-18', ticker: 'GOOGL', signal: 'buy' }, { asOf: '2026-12-18', ticker: 'GOOGL', signal: 'watch' },
      { asOf: '2026-12-21', ticker: 'BRK-B', signal: 'strong_buy' }, { asOf: null, ticker: 'X', signal: 'buy' },
    ])
    expect([...m]).toEqual([['2026-12-18|GOOGL', 'buy'], ['2026-12-21|BRK.B', 'strong_buy']])
  })
  it('기술적 분석 매수·관망·둘 다 매수 그룹', () => {
    const r = (o: Partial<ScoreRow>): ScoreRow => ({ date: '2026-12-21', ticker: 'X', label: 1, exitReturn: 0.01, source: null, score: null, adxRule: false, ...o })
    const hit = (o: Partial<ScoreRow>) => GROUPS.filter((x) => ['tech_buy', 'tech_watch', 'enter_tech_buy'].includes(x.key) && x.test(r(o))).map((x) => x.key)
    expect(hit({ techSignal: 'strong_buy', verdict: 'enter' })).toEqual(['tech_buy', 'enter_tech_buy'])
    expect(hit({ techSignal: 'watch', verdict: 'enter' })).toEqual(['tech_watch'])
    expect(hit({ techSignal: 'buy', verdict: 'wait' })).toEqual(['tech_buy'])
    expect(hit({ techSignal: null, verdict: 'enter' })).toEqual([])
  })
})
