import { describe, expect, it } from 'vitest'
import {
  avgFilledEntry, capStopBelowEntries, fillStartDate, filledRatio, lowSinceRegistration, minLowFrom, normalizeRatios,
} from './positionMath'
import { generateRuleBasedStrategy, parseStrategyResponse } from './strategyAnalyzer'
import type { IndicatorSnapshot } from '@/types/stock'

const r2 = (v: number) => Math.round(v * 100) / 100
const e = (price: number, ratio: number) => ({ price, ratio, reason: '' })

describe('normalizeRatios', () => {
  it('합을 100으로 맞춘다', () => {
    expect(normalizeRatios([e(99, 40)]).map((x) => x.ratio)).toEqual([100])
    expect(normalizeRatios([e(99, 30), e(96, 30), e(93, 30)]).map((x) => x.ratio)).toEqual([33, 33, 34])
  })
  it('비중이 없으면 균등 분배', () => {
    expect(normalizeRatios([e(99, 0), e(96, NaN)]).map((x) => x.ratio)).toEqual([50, 50])
  })
})

describe('capStopBelowEntries', () => {
  it('손절선이 진입가 이상이면 최저 진입가 1% 아래로 내린다', () => {
    expect(capStopBelowEntries([e(99, 50), e(96, 50)], 99, r2)).toEqual({ stopLoss: 95.04, adjusted: true })
  })
  it('이미 충분히 낮으면 그대로', () => {
    expect(capStopBelowEntries([e(99, 50), e(96, 50)], 90, r2)).toEqual({ stopLoss: 90, adjusted: false })
  })
  it('원 단위 반올림 뒤에도 진입가보다 낮다', () => {
    const { stopLoss } = capStopBelowEntries([e(50, 100)], 60, Math.round)
    expect(stopLoss).toBeLessThan(50)
  })
})

describe('체결 기준 평균 진입가', () => {
  const entries = [e(99, 50), e(96, 50)]
  it('2차까지 안 내려왔으면 1차 가격만', () => {
    expect(avgFilledEntry(entries, 98)).toBe(99)
    expect(filledRatio(entries, 98)).toBe(50)
  })
  it('둘 다 닿으면 비중 가중 평균', () => {
    expect(avgFilledEntry(entries, 95)).toBe(97.5)
    expect(filledRatio(entries, 95)).toBe(100)
  })
  it('아직 체결 없음 → null', () => {
    expect(avgFilledEntry(entries, 100)).toBeNull()
    expect(avgFilledEntry(entries, null)).toBeNull()
  })
  it('등록 이후 최저가 = 일봉 최저가와 현재가 중 낮은 값', () => {
    expect(lowSinceRegistration(97, 101)).toBe(97)
    expect(lowSinceRegistration(null, 101)).toBe(101)
    expect(lowSinceRegistration(undefined, null)).toBeNull()
  })
})

describe('fillStartDate / minLowFrom', () => {
  it('미국: 장 마감(16시 ET) 전 등록은 그날, 뒤면 다음 날', () => {
    expect(fillStartDate(new Date('2026-12-18T15:00:00Z'), false)).toBe('2026-12-18') // 10:00 ET
    expect(fillStartDate(new Date('2026-12-18T23:00:00Z'), false)).toBe('2026-12-19') // 18:00 ET
  })
  it('한국: 15:30 KST 기준', () => {
    expect(fillStartDate(new Date('2026-12-18T05:00:00Z'), true)).toBe('2026-12-18') // 14:00 KST
    expect(fillStartDate(new Date('2026-12-18T07:00:00Z'), true)).toBe('2026-12-19') // 16:00 KST
  })
  it('시작일 이전 일봉은 무시', () => {
    const bars = [{ date: '2026-12-17', low: 90 }, { date: '2026-12-18', low: 97 }, { date: '2026-12-21', low: 95 }]
    expect(minLowFrom(bars, '2026-12-18')).toBe(95)
    expect(minLowFrom(bars, '2026-12-22')).toBeNull()
  })
})

describe('전략 결과에 규칙 적용', () => {
  it('AI 응답: 손절선 이하 진입가를 버린 뒤 비중을 100으로 맞춘다', () => {
    const raw = JSON.stringify({
      signal: 'buy', summary: 's',
      buyStrategy: { type: 'split', stopLoss: 95, entries: [{ price: 99, ratio: 50 }, { price: 94, ratio: 50 }] },
      sellStrategy: { targets: [] },
    })
    const out = parseStrategyResponse(raw, 'AAPL')
    expect(out.buyStrategy.entries.map((x) => [x.price, x.ratio])).toEqual([[99, 100]])
  })

  it('규칙 기반: 현재가가 볼린저 하단 아래여도 손절선은 모든 진입가보다 낮다', () => {
    const snap = {
      close: 100, rsi: 25, bbPosition: -0.1, adx: 15, macd: null, signal: null, histogram: null,
      maCrossState: 'neutral', obvDivergence: 'none', volumeRatio: 1,
      ma20: 110, ma60: 120, bbLower: 102, bbUpper: 125, bbMid: 113, atr14: 2, fibLevels: null,
    } as unknown as IndicatorSnapshot
    const out = generateRuleBasedStrategy('AAPL', snap)
    expect(['buy', 'strong_buy']).toContain(out.signal)
    const lowest = Math.min(...out.buyStrategy.entries.map((x) => x.price))
    expect(out.buyStrategy.stopLoss).toBeLessThan(lowest)
    expect(out.buyStrategy.stopLoss).toBeLessThanOrEqual(r2(lowest * 0.99))
  })
})
