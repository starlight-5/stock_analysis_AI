/**
 * 분할 매수(1차·2차 …) 계산 도우미 — 순수 함수만 둔다.
 *
 * - normalizeRatios: 진입 비중 합을 정확히 100으로 맞춘다 (진입가 일부를 버린 뒤에도 평균가가 틀어지지 않게).
 * - capStopBelowEntries: 손절선을 가장 낮은 진입가보다 1% 이상 아래로 내린다 ("매수 즉시 손절" 방지).
 * - filledEntries / avgFilledEntry: 등록 이후 최저가가 닿은 차수만 체결로 보고 평균 진입가를 낸다.
 * - fillStartDate: 등록 시각 이후 첫 거래일 (장 마감 뒤 등록이면 다음 날부터).
 */

export interface Entry { price: number; ratio: number; reason: string }

/** 비중을 합 100으로 다시 나눈다. 비중이 모두 0 이하이면 균등 분배. 반올림 오차는 마지막 항목이 흡수. */
export function normalizeRatios<T extends { ratio: number }>(entries: T[]): T[] {
  if (entries.length === 0) return entries
  const raw = entries.map((e) => (Number.isFinite(e.ratio) && e.ratio > 0 ? e.ratio : 0))
  const sum = raw.reduce((s, v) => s + v, 0)
  const weights = sum > 0 ? raw.map((v) => v / sum) : raw.map(() => 1 / entries.length)
  const out = entries.map((e, i) => ({ ...e, ratio: Math.round(weights[i] * 100) }))
  const diff = 100 - out.reduce((s, e) => s + e.ratio, 0)
  out[out.length - 1].ratio += diff
  return out
}

/**
 * 손절선이 가장 낮은 진입가의 99% 보다 높으면 그 값으로 내린다.
 * round 는 시장별 호가 반올림(원 단위 / 센트 단위). 반올림 뒤에도 진입가 미만이 되도록 한 번 더 확인한다.
 */
export function capStopBelowEntries(
  entries: { price: number }[], stopLoss: number, round: (v: number) => number,
): { stopLoss: number; adjusted: boolean } {
  const prices = entries.map((e) => e.price).filter((p) => Number.isFinite(p) && p > 0)
  if (prices.length === 0) return { stopLoss, adjusted: false }
  const lowest = Math.min(...prices)
  const cap = round(lowest * 0.99)
  if (stopLoss <= cap) return { stopLoss, adjusted: false }
  const safe = cap < lowest ? cap : round(lowest * 0.98)
  return { stopLoss: safe, adjusted: true }
}

/** 최저가(lowSince)가 진입가 이하로 내려온 적 있는 차수 = 체결로 본다. */
export function filledEntries<T extends { price: number }>(entries: T[], lowSince: number | null): T[] {
  if (lowSince == null || !Number.isFinite(lowSince)) return []
  return entries.filter((e) => e.price > 0 && lowSince <= e.price)
}

/** 체결된 차수만으로 비중 가중 평균 진입가. 체결 없음 → null. */
export function avgFilledEntry(entries: Entry[], lowSince: number | null): number | null {
  const filled = filledEntries(entries, lowSince)
  const w = filled.reduce((s, e) => s + Math.max(0, e.ratio), 0)
  if (filled.length === 0) return null
  if (w <= 0) return filled.reduce((s, e) => s + e.price, 0) / filled.length
  return filled.reduce((s, e) => s + e.price * Math.max(0, e.ratio), 0) / w
}

/** 체결된 차수 비중 합 (0~100). */
export function filledRatio(entries: Entry[], lowSince: number | null): number {
  return filledEntries(entries, lowSince).reduce((s, e) => s + Math.max(0, e.ratio), 0)
}

/** 등록 이후 최저가: 일봉 최저가(등록 다음 거래일부터)와 지금 시세 중 낮은 값. */
export function lowSinceRegistration(lowFromBars: number | null | undefined, current: number | null | undefined): number | null {
  const vals = [lowFromBars, current].filter((v): v is number => v != null && Number.isFinite(v) && v > 0)
  return vals.length ? Math.min(...vals) : null
}

/**
 * 체결 판정에 쓸 첫 일봉 날짜 (YYYY-MM-DD).
 * 등록 시각을 거래소 현지 날짜로 바꾸고, 장 마감 뒤 등록이면 다음 날부터 센다.
 * 미국: America/New_York 16:00 마감, 한국: Asia/Seoul 15:30 마감.
 */
export function fillStartDate(registeredAt: Date, isKR: boolean): string {
  const tz = isKR ? 'Asia/Seoul' : 'America/New_York'
  const closeMin = isKR ? 15 * 60 + 30 : 16 * 60
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(registeredAt).map((p) => [p.type, p.value]),
  )
  const date = `${parts.year}-${parts.month}-${parts.day}`
  const minutes = Number(parts.hour) * 60 + Number(parts.minute)
  if (minutes < closeMin) return date
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** 일봉 중 startDate 이후 최저가. 해당 일봉이 없으면 null. */
export function minLowFrom(bars: { date: string; low: number }[], startDate: string): number | null {
  let min: number | null = null
  for (const b of bars) {
    if (b.date < startDate || !Number.isFinite(b.low) || b.low <= 0) continue
    if (min == null || b.low < min) min = b.low
  }
  return min
}
