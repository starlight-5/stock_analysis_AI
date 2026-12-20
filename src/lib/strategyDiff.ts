/** 같은 거래일에 전략을 새로 만들었을 때, 이전 전략과 달라진 점을 한 줄씩. */
import type { StrategyResult } from '@/types/stock'

const SIGNAL_KO: Record<StrategyResult['signal'], string> = {
  strong_buy: '강력 매수', buy: '매수', watch: '관망', sell: '매도', strong_sell: '강력 매도',
}

export function strategyDiff(prev: StrategyResult, next: StrategyResult, fmt: (v: number) => string): string[] {
  const out: string[] = []
  if (prev.signal !== next.signal) out.push(`신호 ${SIGNAL_KO[prev.signal]} → ${SIGNAL_KO[next.signal]}`)
  const pe = prev.buyStrategy.entries, ne = next.buyStrategy.entries
  const n = Math.max(pe.length, ne.length)
  for (let i = 0; i < n; i++) {
    const a = pe[i], b = ne[i]
    if (a && b && (a.price !== b.price || a.ratio !== b.ratio)) out.push(`${i + 1}차 ${fmt(a.price)}(${a.ratio}%) → ${fmt(b.price)}(${b.ratio}%)`)
    else if (a && !b) out.push(`${i + 1}차 ${fmt(a.price)} 삭제`)
    else if (!a && b) out.push(`${i + 1}차 ${fmt(b.price)} 추가`)
  }
  if (prev.buyStrategy.stopLoss !== next.buyStrategy.stopLoss) out.push(`손절 ${fmt(prev.buyStrategy.stopLoss)} → ${fmt(next.buyStrategy.stopLoss)}`)
  const pt = prev.sellStrategy.targets[0]?.price, nt = next.sellStrategy.targets[0]?.price
  if (pt !== nt && pt != null && nt != null) out.push(`1차 목표 ${fmt(pt)} → ${fmt(nt)}`)
  return out
}
