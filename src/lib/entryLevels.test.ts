import { describe, expect, it } from 'vitest'
import { entryLevels, snapEntries } from './entryLevels'
import type { IndicatorSnapshot } from '@/types/stock'

const r2 = (v: number) => Math.round(v * 100) / 100
const snap = (o: Partial<IndicatorSnapshot>) => ({
  asOfDate: '2026-12-18', close: 100, ma5: 101, ma20: 97, ma60: 92, ma120: 70,
  bbMid: 96.6, bbLower: 90, bbUpper: 110, fibLevels: null, ...o,
}) as unknown as IndicatorSnapshot

describe('entryLevels', () => {
  it('기준 종가 + 종가 아래 지지선, 높은 순', () => {
    const lv = entryLevels(snap({}), r2)
    expect(lv.map((l) => l.key)).toEqual(['close', 'ma20', 'ma60', 'bbLower'])
  })
  it('1% 안쪽 후보는 이름만 합치고, 종가 위·−20% 아래는 버린다', () => {
    const lv = entryLevels(snap({}), r2)
    expect(lv.find((l) => l.key === 'ma20')!.label).toBe('MA20 · 볼린저 중심선')
    expect(lv.some((l) => l.key === 'ma5' || l.key === 'ma120')).toBe(false)
  })
  it('같은 종가·지표면 항상 같은 후보 (현재가와 무관)', () => {
    expect(entryLevels(snap({}), r2)).toEqual(entryLevels(snap({}), r2))
  })
})

describe('snapEntries', () => {
  const lv = entryLevels(snap({}), r2)
  it('level 키가 맞으면 그 가격으로', () => {
    const out = snapEntries([{ price: 98.7, ratio: 50, reason: 'x', level: 'ma60' }], lv)
    expect(out[0]).toMatchObject({ price: 92, level: 'ma60' })
  })
  it('키가 없으면 가장 가까운 후보로, 같은 후보는 비중 합산', () => {
    const out = snapEntries([
      { price: 99, ratio: 40, reason: '1차' },
      { price: 98.5, ratio: 30, reason: '1차 근처' },
      { price: 96, ratio: 30, reason: '2차' },
    ], lv)
    expect(out.map((e) => [e.price, e.ratio])).toEqual([[100, 70], [97, 30]])
    expect(out[1].reason).toContain('MA20')
  })
})

describe('전략에 적용', async () => {
  const { parseStrategyResponse, generateRuleBasedStrategy } = await import('./strategyAnalyzer')
  it('AI 응답의 진입가를 후보로 맞춘다', () => {
    const raw = JSON.stringify({
      signal: 'buy', summary: 's',
      buyStrategy: { type: 'split', stopLoss: 88, entries: [{ price: 99.1, ratio: 50 }, { level: 'ma20', price: 95, ratio: 50 }] },
      sellStrategy: { targets: [] },
    })
    const out = parseStrategyResponse(raw, 'AAPL', snap({}))
    expect(out.buyStrategy.entries.map((e) => [e.price, e.level])).toEqual([[100, 'close'], [97, 'ma20']])
  })
  it('규칙 기반도 후보 가격만 쓴다', () => {
    const s = snap({ rsi: 25, bbPosition: 0.1, adx: 15, atr14: 2, maCrossState: 'neutral', obvDivergence: 'none', volumeRatio: 1 } as Partial<IndicatorSnapshot>)
    const prices = new Set(entryLevels(s, r2).map((l) => l.price))
    const out = generateRuleBasedStrategy('AAPL', s)
    for (const e of out.buyStrategy.entries) expect(prices.has(e.price)).toBe(true)
  })
})
