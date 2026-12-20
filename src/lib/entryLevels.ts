/**
 * 분할 매수 진입가 후보 — 일봉 종가 기준 지지 가격대.
 *
 * 진입가를 "현재가 −1%"처럼 실시간 가격에 묶으면 분석할 때마다 진입가가 따라 움직인다.
 * 그래서 진입가는 이 후보(이동평균·볼린저·피보나치·스윙 저점·기준 종가) 중에서만 고른다.
 * 후보는 그날 종가(snap.close)와 지표만으로 정해지므로 같은 거래일 안에서는 다시 분석해도 같다.
 */
import type { IndicatorSnapshot, StrategyEntry } from '@/types/stock'

export interface EntryLevel { key: string; label: string; price: number }

const MIN_GAP = 0.01   // 1% 안쪽으로 붙은 후보는 하나로 합친다
const FLOOR = 0.8      // 종가 −20% 아래 후보는 버린다
const MAX_LEVELS = 6

/** 종가 이하의 지지 가격대를 높은 순으로. 첫 번째는 항상 기준 종가. */
export function entryLevels(snap: IndicatorSnapshot, round: (v: number) => number): EntryLevel[] {
  const close = snap.close
  if (!(close > 0)) return []
  const f = snap.fibLevels
  const raw: [string, string, number | null | undefined][] = [
    ['ma5', 'MA5', snap.ma5],
    ['ma20', 'MA20', snap.ma20],
    ['ma60', 'MA60', snap.ma60],
    ['ma120', 'MA120', snap.ma120],
    ['bbMid', '볼린저 중심선', snap.bbMid],
    ['bbLower', '볼린저 하단', snap.bbLower],
    ['fib382', '피보나치 38.2%', f?.l382],
    ['fib500', '피보나치 50%', f?.l500],
    ['fib618', '피보나치 61.8%', f?.l618],
    ['swingLow', '60일 스윙 저점', f?.swingLow],
  ]
  const below = raw
    .filter((x): x is [string, string, number] => typeof x[2] === 'number' && Number.isFinite(x[2]))
    .filter(([, , p]) => p < close * (1 - MIN_GAP) && p >= close * FLOOR)
    .sort((a, b) => b[2] - a[2])

  const out: EntryLevel[] = [{ key: 'close', label: `기준 종가 (${snap.asOfDate})`, price: round(close) }]
  for (const [key, label, p] of below) {
    const last = out[out.length - 1]
    if (last.price - p < last.price * MIN_GAP) {
      if (last.key !== 'close') last.label = `${last.label} · ${label}` // 붙어 있는 가격대는 이름만 합친다
      continue
    }
    out.push({ key, label, price: round(p) })
    if (out.length >= MAX_LEVELS) break
  }
  return out
}

/**
 * 진입가를 후보에 맞춘다. level 키가 맞으면 그 후보, 아니면 가장 가까운 후보.
 * 같은 후보로 모인 차수는 비중을 더해 하나로 합친다. 후보가 없으면 그대로.
 */
export function snapEntries<T extends StrategyEntry & { level?: string }>(entries: T[], levels: EntryLevel[]): T[] {
  if (!levels.length) return entries
  const byKey = new Map(levels.map((l) => [l.key, l]))
  const merged = new Map<string, T>()
  for (const e of entries) {
    const lv = (e.level && byKey.get(e.level)) ||
      levels.reduce((best, l) => (Math.abs(l.price - e.price) < Math.abs(best.price - e.price) ? l : best), levels[0])
    const prev = merged.get(lv.key)
    if (prev) { prev.ratio += e.ratio; continue }
    merged.set(lv.key, { ...e, price: lv.price, level: lv.key, reason: tagReason(e.reason, lv.label) })
  }
  return [...merged.values()].sort((a, b) => b.price - a.price)
}

function tagReason(reason: string, label: string): string {
  return reason.includes(label) ? reason : `${label} — ${reason}`.replace(/ — $/, '')
}
