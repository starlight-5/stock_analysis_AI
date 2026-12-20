import { describe, expect, it } from 'vitest'
import { strategyDiff } from './strategyDiff'
import type { StrategyResult } from '@/types/stock'

const s = (signal: StrategyResult['signal'], entries: [number, number][], stop: number, t1: number) => ({
  signal, buyStrategy: { entries: entries.map(([price, ratio]) => ({ price, ratio, reason: '' })), stopLoss: stop },
  sellStrategy: { targets: [{ price: t1, ratio: 100, reason: '' }] },
}) as unknown as StrategyResult

describe('strategyDiff', () => {
  const f = (v: number) => 'USD' + v
  it('같으면 빈 목록', () => {
    expect(strategyDiff(s('buy', [[100, 50], [97, 50]], 90, 110), s('buy', [[100, 50], [97, 50]], 90, 110), f)).toEqual([])
  })
  it('신호·차수·손절·목표 변화', () => {
    expect(strategyDiff(s('buy', [[100, 50], [97, 50]], 90, 110), s('watch', [[97, 100]], 92, 108), f)).toEqual([
      '신호 매수 → 관망', '1차 USD100(50%) → USD97(100%)', '2차 USD97 삭제', '손절 USD90 → USD92', '1차 목표 USD110 → USD108',
    ])
  })
})
