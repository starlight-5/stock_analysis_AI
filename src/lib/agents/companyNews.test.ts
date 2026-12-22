import { describe, expect, it } from 'vitest'
import { companyFacts, pickHeadlines } from './companyNews'

const now = new Date('2026-12-22T00:00:00Z')
const at = (d: string) => Date.parse(d) / 1000
const n = (title: string, d = '2026-12-21T00:00:00Z', relatedTickers = ['ADBE']) => ({ title, publisher: 'P', providerPublishTime: at(d), relatedTickers })

describe('뉴스 고르기', () => {
  it('오래된 기사, 다른 종목, 묶음 기사, 시장조사 광고, 중복을 뺀다', () => {
    const out = pickHeadlines([
      n('Zero-growth guide'), n('Zero-growth guide'), n('2 No-Brainer Stocks to Buy Before 2027'), n('Old', '2026-12-10T00:00:00Z'), n('Other', undefined, ['CRM']),
      n('Roundup', undefined, ['ADBE', 'A', 'B', 'C', 'D', 'E']), n('App Analytics Market Forecast to Grow from $1 Billion, Profiling Adobe'),
      n('Future', '2026-12-23T00:00:00Z'),
    ], 'ADBE', now)
    expect(out.map((x) => x.title)).toEqual(['Zero-growth guide'])
  })
  it('새 기사부터 6건까지', () => {
    const out = pickHeadlines(Array.from({ length: 9 }, (_, i) => n(`t${i}`, `2026-12-2${i % 2}T0${i}:00:00Z`)), 'ADBE', now)
    expect(out).toHaveLength(6)
    expect(out[0].title).toBe('t7')
  })
})

describe('회사 전망', () => {
  const facts = (filed: string, text = 'FY2027 ARR +3%') => {
    const ids: string[] = []
    companyFacts((_s, id) => { ids.push(id) }, '2026-12-21', { filed, text }, [{ date: '2026-12-20', publisher: 'P', title: 'T' }])
    return ids
  }
  it('최근 전망과 뉴스를 넣고, 오래됐거나 빈 전망은 뺀다', () => {
    expect(facts('2026-12-09')).toEqual(['outlook', 'news1'])
    expect(facts('2026-06-01')).toEqual(['news1'])
    expect(facts('2026-12-09', '')).toEqual(['news1'])
  })
})
