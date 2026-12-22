/** 미국 동부 시간 기준 날짜 계산 (서머타임은 Intl 이 처리한다). */
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
})

export function easternNow(now: Date): { date: string; hour: number } {
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 }
}

export function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()

/**
 * 이번 실행이 다룰 거래일: 동부 17시 이후면 오늘, 아니면 어제. 주말이면 금요일로 되돌린다.
 * 휴장일은 여기서 모른다 → Tiingo SPY 에 그날이 끝내 없으면 run.ts 가 '휴장' 으로 처리한다.
 */
export function tradeDate(now: Date): string {
  const e = easternNow(now)
  let d = e.hour >= 17 ? e.date : addDays(e.date, -1)
  while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, -1)
  return d
}

/**
 * 그 거래일의 마지막 예약 실행(UTC 다음 날 05:10)이거나 그 뒤에 부른 실행인지.
 * 더 이어 줄 예약이 없으므로 토론이 남아도 판단·메일까지 끝낸다. vercel.json 의 마지막 시각과 함께 바꾼다.
 */
export const isFinalRun = (date: string, now: Date) => now.getTime() >= Date.parse(`${addDays(date, 1)}T05:00:00Z`)

/** 날짜 문자열로 만든 결정적 난수 (무작위 후보를 다시 돌려도 같게) */
export function seededRandom(seed: string): () => number {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619)
  let s = h >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
