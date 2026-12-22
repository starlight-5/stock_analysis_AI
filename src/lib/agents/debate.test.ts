/**
 * 토론·환각률 단위 테스트. Gemini 를 부르지 않고 가짜 LLM 으로 흐름·형식 검증·점수·환각률 계산을 확인한다.
 */
import { describe, expect, it } from 'vitest'
import { buildFactBrief, briefText, type FactBrief } from './factBrief'
import { allowedFrom, extractNumbers, measure } from './hallucination'
import { PERSONAS, checkRound1, runDebate, stanceScore, type LlmCall } from './debate'
import type { SeriesInput } from '@/lib/ml/features'

function synthSeries(n = 300): SeriesInput {
  const date: string[] = []
  const d = new Date(Date.UTC(2025, 0, 1))
  while (date.length < n) {
    if (d.getUTCDay() % 6 !== 0) date.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  const close = date.map((_, i) => 100 + 10 * Math.sin(i / 15) + i * 0.05)
  return {
    date, close,
    open: close.map((c) => c * 0.998), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99),
    volume: close.map((_, i) => 1e6 + (i % 7) * 1e5),
    vix: close.map(() => 18.5), us10y: close.map(() => 4.25),
    per: close.map(() => 25), roe: close.map(() => 0.3), ps: close.map(() => 6),
    isEtf: false, earningsReactDates: [date[40], date[103], date[166], date[229], date[292]],
  }
}

const brief: FactBrief = buildFactBrief({
  ticker: 'TEST', series: synthSeries(), market: null,
  fundamentals: { revenue_ttm: 4.788e11, ni_ttm: 1.322e11, eps_ttm: 8.98, market_cap: 4.9084e12 },
  prediction: { up: 0.4, flat: 0.25, down: 0.35 },
})

describe('공통 자료', () => {
  it('사실 id 가 겹치지 않고 숫자 사실은 모두 유한하다', () => {
    const ids = brief.facts.map((f) => f.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const f of brief.facts) if (typeof f.value === 'number') expect(Number.isFinite(f.value)).toBe(true)
    expect(ids).toEqual(expect.arrayContaining(['close', 'rsi14', 'per', 'p_up', 'earn_last', 'vix']))
  })
  it('큰 금액은 조·억 달러로 적는다', () => {
    expect(brief.facts.find((f) => f.id === 'market_cap')?.text).toBe('4.91조 달러')
    expect(brief.facts.find((f) => f.id === 'revenue_ttm')?.text).toBe('4,788억 달러')
  })
})

describe('환각률', () => {
  const allowed = allowedFrom('종가 337.76달러, RSI 45.4, 기준일 2026-12-18, 20거래일 수익률 -3.3%, 매출 4,788억 달러')
  it('숫자·날짜·천 단위 쉼표를 뽑는다', () => {
    expect(extractNumbers('2026-12-18 종가 337.76달러, 매출 4,788억').map((t) => t.raw)).toEqual(['2026-12-18', '337.76달러', '4,788'])
  })
  it('자료 값을 반올림해 쓴 숫자와 부호만 다른 숫자는 근거가 있다', () => {
    const r = measure([['a', '종가 337.8달러, RSI 45, 3.3% 하락, 매출 4,788억 달러, 2026-12-18 기준']], allowed)
    expect(r.unsupported).toBe(0)
    expect(r.total).toBe(5)
  })
  it('영어 원문 금액을 우리말로 정확히 옮긴 숫자는 근거가 있고, 틀리게 옮기면 환각이다', () => {
    const en = allowedFrom('Revenue $27.90 billion, charge $520 million, +/- $400 Million, quarter ending December 27, 2026, EPS $4.35 +/- $0.20, sales up 3 percent')
    expect(measure([['a', '매출 $27.90 billion, 279억 달러, 비용 5.2억 달러, 4억 달러, 2026-12-27, EPS 0.20달러, 3% 증가']], en).unsupported).toBe(0)
    expect(measure([['a', '매출 27.9억 달러']], en).unsupported).toBe(1)
  })
  it('자료에 없는 숫자·날짜·단위 변환 숫자는 환각으로 센다', () => {
    const r = measure([['a', '목표 주가 400달러, 2027-01-30 발표, 매출 47.9십억 달러, RSI 45.4']], allowed)
    expect(r.examples.map((e) => e.raw)).toEqual(['2027-01-30', '400달러', '47.9'])
    expect(r.rate).toBeCloseTo(3 / 4)
  })
  it('소수 두 자리 이상 줄인 반올림은 근거로 보지 않는다 (2.96배 → 3배)', () => {
    const al = allowedFrom('거래량 2.96배')
    expect(measure([['a', '거래량 3.0배, 약 2.96배']], al).unsupported).toBe(0)
    expect(measure([['a', '확률이 3배 높다']], al).unsupported).toBe(1)
  })
  it('단위가 붙은 숫자는 자료 숫자와 단위가 같아야 한다', () => {
    const al = allowedFrom('20거래일 수익률: -3.3%, 거래량 2.96배')
    expect(measure([['a', '3% 하락, 3.3%']], al).unsupported).toBe(0)
    expect(measure([['a', '3배 높다, 3.3배']], al).unsupported).toBe(2)
  })
})

describe('토론 흐름', () => {
  const fake = (bad = false): { llm: LlmCall; prompts: string[] } => {
    const prompts: string[] = []
    let first = true
    const llm: LlmCall = async ({ role, prompt }) => {
      prompts.push(prompt)
      if (role === 'moderator') {
        return { model: 'fake:pro', text: JSON.stringify({ consensus: ['RSI 는 중립권'], disputes: ['밸류에이션 평가가 갈림'], watch: [{ variable: '다음 실적 발표', facts: ['earn_next'] }], summary: '관망 우세. 목표 주가 999달러는 자료에 없다.' }) }
      }
      if (prompt.includes('반박')) {
        const target = PERSONAS.find((p) => !prompt.startsWith(`당신은 "${p.name}"`))!.id
        return { model: 'fake:flash', text: JSON.stringify({ target, rebuttal: 'PER 가 높다', facts: ['per', 'nope'], stance: prompt.startsWith('당신은 "리스크 관리자"') ? '매도' : '매수', confidence: 3, change_reason: '유지' }) }
      }
      if (bad && first) {
        first = false
        return { model: 'fake:flash', text: '{"stance":"강력매수"}' }
      }
      return { model: 'fake:flash', text: '```json\n' + JSON.stringify({ stance: '관망', confidence: 2, thesis: '판단 보류', evidence: [{ claim: 'RSI 가 중립', facts: ['rsi14'] }], risks: ['변동성'] }) + '\n```' }
    }
    return { llm, prompts }
  }

  it('1·2라운드·사회자가 끝까지 나오고 점수·환각률·잘못된 인용을 계산한다', async () => {
    const { llm, prompts } = fake()
    const d = await runDebate(brief, llm)
    expect(d.analysts).toHaveLength(4)
    expect(d.calls).toBe(9)
    expect(prompts[0]).toContain(briefText(brief))
    expect(d.score).toBe(3 + 3 + 3 - 3)
    expect(d.hallucination.byAgent.moderator.unsupported).toBe(1)
    expect(d.hallucination.examples).toEqual([{ where: 'moderator.summary', raw: '999달러' }])
    expect(d.invalidCitations.filter((c) => c.id === 'nope')).toHaveLength(4)
    for (const a of d.analysts) expect(a.round2.target).not.toBe(a.persona)
  })

  it('형식이 틀린 답은 한 번 다시 묻는다', async () => {
    const { llm } = fake(true)
    const d = await runDebate(brief, llm)
    expect(d.calls).toBe(10)
  })

  it('입장·확신도 검증과 점수 규칙', () => {
    expect(() => checkRound1({ stance: '강력매수', confidence: 3 })).toThrow()
    expect(() => checkRound1({ stance: '매수', confidence: 6, thesis: 'x', evidence: [{ claim: 'x', facts: [] }], risks: ['x'] })).toThrow()
    expect(stanceScore('매수', 5) + stanceScore('매도', 2) + stanceScore('관망', 4)).toBe(3)
  })
})
