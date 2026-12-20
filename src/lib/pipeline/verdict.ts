/**
 * 진입 판단: 종목마다 "지금 진입 / 대기 / 비추천" 한 줄과 근거.
 *
 * 매일 파이프라인이 토론까지 끝낸 뒤(메일 직전) 113종목 전부에 매기고 dl_prediction 에 저장한다.
 * 저장된 판단으로 성적표의 '진입 판단' 줄(6번째 비교 대상)을 만든다 — 나중에 규칙을 바꿔도 과거 판단은 그대로 남는다.
 * 규칙을 바꾸면 VERDICT_VERSION 을 올린다.
 *
 * 규칙 (위에서부터 먼저 걸리는 것)
 *   비추천: 딥러닝 '판단 보류'(학습 범위를 크게 벗어남) / 토론 점수 < 0 / 상승 확률 하위 20%
 *   지금 진입: 상승 확률 상위 20% 이고, 토론이 반대하지 않고(점수 ≥ 0 또는 토론 안 함),
 *             토론 찬성(점수 > 0) 또는 ADX 상승 추세 중 하나가 받쳐 줄 때
 *   대기: 나머지
 *
 * 화면에서는 여기에 실시간 가격을 더한다 (finalizeVerdict): '지금 진입'이어도 현재가가 전략의 1차 진입가보다
 * 1% 넘게 위면 '대기', 매도 신호이거나 손절선 3% 이내면 '비추천'.
 */

export const VERDICT_VERSION = 'v1'
export type Verdict = 'enter' | 'wait' | 'avoid'

export const VERDICT_LABEL: Record<Verdict, string> = { enter: '지금 진입', wait: '대기', avoid: '비추천' }

export interface VerdictInput {
  ticker: string
  pUp: number
  hold: boolean
  holdReason?: string | null
  adxRule: boolean
  score: number | null // 토론 점수 (토론 안 했으면 null)
}

export interface VerdictOut { ticker: string; verdict: Verdict; reasons: string[] }

const pct = (x: number) => `${Math.round(x * 100)}%`

/** 하루치 예측 전체를 받아 상승 확률 순위(판단 보류 제외)를 매기고 판단한다. */
export function decideAll(rows: VerdictInput[], band = 0.2): VerdictOut[] {
  const ranked = rows.filter((r) => !r.hold && Number.isFinite(r.pUp)).sort((a, b) => b.pUp - a.pUp)
  const n = ranked.length
  const rank = new Map(ranked.map((r, i) => [r.ticker, i]))
  const top = Math.max(1, Math.round(n * band))
  return rows.map((r) => {
    const i = rank.get(r.ticker)
    const pos = i == null ? null : { i, n, isTop: i < top, isBottom: i >= n - top }
    return { ticker: r.ticker, ...decideOne(r, pos) }
  })
}

export function decideOne(
  r: VerdictInput, pos: { i: number; n: number; isTop: boolean; isBottom: boolean } | null,
): { verdict: Verdict; reasons: string[] } {
  const rankText = pos ? `상승 확률 ${pct(r.pUp)} (${pos.n}종목 중 ${pos.i + 1}위)` : `상승 확률 ${pct(r.pUp)}`
  if (r.hold) return { verdict: 'avoid', reasons: [`딥러닝 판단 보류${r.holdReason ? ` (${r.holdReason})` : ''} — 평소와 너무 다른 움직임`] }
  if (r.score != null && r.score < 0) return { verdict: 'avoid', reasons: [`토론 반대 (점수 ${r.score})`, rankText] }
  if (pos?.isBottom) return { verdict: 'avoid', reasons: [`${rankText} — 하위 20%`] }

  const support: string[] = []
  if (r.score != null && r.score > 0) support.push(`토론 찬성 (점수 +${r.score})`)
  if (r.adxRule) support.push('ADX 상승 추세 (ADX > 25, +DI > −DI)')
  if (pos?.isTop && support.length) return { verdict: 'enter', reasons: [`${rankText} — 상위 20%`, ...support] }

  const reasons = [rankText]
  if (pos?.isTop) reasons.push('상위권이지만 토론 찬성이나 상승 추세 같은 받쳐 줄 근거가 없음')
  else reasons.push('상위 20% 아님')
  if (r.score === 0) reasons.push('토론 중립 (점수 0)')
  return { verdict: 'wait', reasons }
}

/** 화면용: 저장된 판단에 지금 가격·전략을 더한다. 전략이 없으면 저장된 판단 그대로. */
export function finalizeVerdict(
  base: { verdict: Verdict; reasons: string[] },
  live: {
    price: number | null
    signal?: 'strong_buy' | 'buy' | 'watch' | 'sell' | 'strong_sell' | null
    firstEntry?: number | null
    stopLoss?: number | null
    fmt?: (v: number) => string
  },
): { verdict: Verdict; reasons: string[] } {
  const fmt = live.fmt ?? ((v: number) => v.toFixed(2))
  const { price } = live
  if (live.signal === 'sell' || live.signal === 'strong_sell') {
    return { verdict: 'avoid', reasons: ['종목 분석 전략이 매도 신호', ...base.reasons] }
  }
  if (price != null && live.stopLoss != null && live.stopLoss > 0 && (price - live.stopLoss) / price < 0.03) {
    return { verdict: 'avoid', reasons: [`손절선 ${fmt(live.stopLoss)}까지 3% 이내`, ...base.reasons] }
  }
  if (base.verdict === 'enter' && price != null && live.firstEntry != null && live.firstEntry > 0 && price > live.firstEntry * 1.01) {
    const gap = ((live.firstEntry - price) / price) * 100
    return { verdict: 'wait', reasons: [`1차 진입가 ${fmt(live.firstEntry)}까지 ${gap.toFixed(1)}% — 그 근처에서 진입`, ...base.reasons] }
  }
  return base
}
