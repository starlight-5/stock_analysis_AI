import { describe, expect, it } from 'vitest'
import { decideAll, finalizeVerdict, type VerdictInput } from './verdict'

const row = (ticker: string, pUp: number, o: Partial<VerdictInput> = {}): VerdictInput =>
  ({ ticker, pUp, hold: false, adxRule: false, score: null, ...o })

// 10종목: A(0.9) … J(0.0) → 상위 20% = A,B / 하위 20% = I,J
const base = 'ABCDEFGHIJ'.split('').map((t, i) => row(t, 0.9 - i * 0.1))
const by = (rows: VerdictInput[]) => new Map(decideAll(rows).map((v) => [v.ticker, v]))

describe('decideAll', () => {
  it('상위 20% + 받쳐 줄 근거가 있어야 지금 진입', () => {
    const m = by(base.map((r) => (r.ticker === 'A' ? { ...r, adxRule: true } : r.ticker === 'B' ? { ...r, score: 2 } : r)))
    expect(m.get('A')!.verdict).toBe('enter')
    expect(m.get('B')!.verdict).toBe('enter')
    expect(m.get('A')!.reasons[0]).toContain('10종목 중 1위')
  })
  it('상위권이어도 근거가 없으면 대기', () => {
    expect(by(base).get('A')!.verdict).toBe('wait')
  })
  it('토론 반대·판단 보류·하위 20%는 비추천', () => {
    const m = by(base.map((r) =>
      r.ticker === 'A' ? { ...r, score: -1, adxRule: true } : r.ticker === 'C' ? { ...r, hold: true, holdReason: '거래량 급증' } : r))
    expect(m.get('A')!.verdict).toBe('avoid')
    expect(m.get('C')!.verdict).toBe('avoid')
    expect(m.get('C')!.reasons[0]).toContain('거래량 급증')
    expect(m.get('J')!.verdict).toBe('avoid')
  })
  it('판단 보류 종목은 순위에서 빠진다', () => {
    const m = by(base.map((r) => (r.ticker === 'A' ? { ...r, hold: true } : r.ticker === 'C' ? { ...r, adxRule: true } : r)))
    // A 제외 9종목 → 상위 2개 = B, C
    expect(m.get('C')!.verdict).toBe('enter')
  })
  it('중간 순위는 대기', () => {
    expect(by(base).get('E')!.verdict).toBe('wait')
  })
})

describe('finalizeVerdict', () => {
  const enter = { verdict: 'enter' as const, reasons: ['r'] }
  it('현재가가 1차 진입가보다 1% 넘게 위면 대기', () => {
    const v = finalizeVerdict(enter, { price: 105, firstEntry: 100 })
    expect(v.verdict).toBe('wait')
    expect(v.reasons[0]).toContain('1차 진입가')
  })
  it('1차 진입가 근처면 그대로 진입', () => {
    expect(finalizeVerdict(enter, { price: 100.5, firstEntry: 100 }).verdict).toBe('enter')
  })
  it('매도 신호·손절선 3% 이내는 비추천', () => {
    expect(finalizeVerdict(enter, { price: 100, signal: 'sell' }).verdict).toBe('avoid')
    expect(finalizeVerdict(enter, { price: 100, stopLoss: 98 }).verdict).toBe('avoid')
  })
  it('전략·가격 정보가 없으면 저장된 판단 그대로', () => {
    expect(finalizeVerdict(enter, { price: null })).toEqual(enter)
  })
})
