/**
 * 실제 결과: 예측일 종가 진입, 이후 10거래일 동안 +2ATR(목표) / −1ATR(손절) 중 먼저 닿는 쪽.
 * ml/stockml/labels.py triple_barrier 와 같은 규칙 (같은 날 둘 다 닿으면 손절, 갭이면 시가 체결).
 */
export interface Bar { open: number; high: number; low: number; close: number }
export interface Outcome { label: 1 | 0 | -1; hitDay: number; exitReturn: number }

export const HORIZON = 10
export const K_UP = 2
export const M_DOWN = 1

/** bars[0] = 예측일, 이후 최소 HORIZON 개 필요. 모자라면 null (아직 확정 안 됨) */
export function tripleBarrier(bars: Bar[], atr: number, k = K_UP, m = M_DOWN, horizon = HORIZON): Outcome | null {
  if (bars.length < horizon + 1 || Number.isNaN(atr) || atr <= 0) return null
  const c0 = bars[0].close
  const up = c0 + k * atr
  const dn = c0 - m * atr
  for (let j = 1; j <= horizon; j++) {
    const b = bars[j]
    if (b.low <= dn) return { label: -1, hitDay: j, exitReturn: Math.min(b.open, dn) / c0 - 1 }
    if (b.high >= up) return { label: 1, hitDay: j, exitReturn: Math.max(b.open, up) / c0 - 1 }
  }
  return { label: 0, hitDay: horizon, exitReturn: bars[horizon].close / c0 - 1 }
}
