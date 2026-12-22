/**
 * 금리·물가·고용 요약과 발표 일정 → 토론 자료 사실.
 *
 * - 값: ml_macro_context (FRED, GitHub Actions 의 ml-sync 가 매일 채움). 모델 입력이 아니라 토론 자료 전용.
 * - FOMC: 연준 공식 일정 (federalreserve.gov/monetarypolicy/fomccalendars.htm, 2026-12-21 확인). 결정 발표일(회의 둘째 날).
 * - CPI·고용 다음 발표일: 공식 일정(lib/calendar/schedule.ts). 일정이 끝났으면 직전 발표일로 추정하고 '추정'으로 적는다.
 */
import { CPI, JOBS } from '@/lib/calendar/schedule'

export interface MacroContext {
  fed?: { upper: number; lower: number; asOf: string; lastChange?: { date: string; delta: number } }
  cpi?: { yoy: number; month: string }
  coreCpi?: { yoy: number; month: string }
  unrate?: { value: number; prev: number; month: string }
  payrolls?: { change: number; month: string }
  releases?: { cpi?: string[]; jobs?: string[] }
}

/** [결정 발표일, 경제 전망(SEP) 동반 여부]. 2027년은 연준이 '잠정'으로 공개한 일정. 2028-01-26 은 페이지 주석의 다음 회의. */
export const FOMC: [string, boolean][] = [
  ['2026-01-28', false], ['2026-03-18', true], ['2026-04-29', false], ['2026-06-17', true],
  ['2026-07-29', false], ['2026-09-16', true], ['2026-10-28', false], ['2026-12-09', true],
  ['2027-01-27', false], ['2027-03-17', true], ['2027-04-28', false], ['2027-06-09', true],
  ['2027-07-28', false], ['2027-09-15', true], ['2027-10-27', false], ['2027-11-17', true],
  ['2028-01-26', false],
]

const DAY = 86_400_000
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / DAY)

/** asOf 다음(같은 날 제외) 첫 FOMC 결정일 */
export function nextFomc(asOf: string): { date: string; sep: boolean } | null {
  const hit = FOMC.find(([d]) => d > asOf)
  return hit ? { date: hit[0], sep: hit[1] } : null
}

/** 그달 첫 금요일. 1일이면(예: 1월 1일 휴일) 보통 한 주 뒤에 발표돼 둘째 금요일로 본다. */
function firstFriday(y: number, m: number): string {
  const d = new Date(Date.UTC(y, m, 1))
  d.setUTCDate(1 + ((5 - d.getUTCDay() + 7) % 7))
  if (d.getUTCDate() === 1) d.setUTCDate(8)
  return iso(d.getTime())
}

/** 고용지표: 보통 매달 첫 금요일. 직전 발표 다음 달부터 asOf 이후 첫 날짜. */
export function nextJobs(last: string, asOf: string): string {
  let y = Number(last.slice(0, 4)), m = Number(last.slice(5, 7)) // m: 다음 달(0 기준)
  for (let i = 0; i < 24; i++) {
    const d = firstFriday(y, m)
    if (d > asOf && d > last) return d
    m++; if (m > 11) { m = 0; y++ }
  }
  return firstFriday(y, m)
}

/** CPI: 직전 발표와 같은 날짜쯤 다음 달 (주말이면 다음 평일). asOf 이후 첫 날짜. */
export function nextCpi(last: string, asOf: string): string {
  const day = Number(last.slice(8, 10))
  let y = Number(last.slice(0, 4)), m = Number(last.slice(5, 7)) // 다음 달(0 기준)
  for (let i = 0; i < 24; i++) {
    if (m > 11) { m = 0; y++ }
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    const d = new Date(Date.UTC(y, m, Math.min(day, dim)))
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1)
    const s = iso(d.getTime())
    if (s > asOf) return s
    m++
  }
  return iso(toMs(asOf) + 30 * DAY)
}

type Add = (section: string, id: string, label: string, value: number | string, text: string) => void

const fmt = (x: number, d: number) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const signed = (x: number, d: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${fmt(Math.abs(x), d)}`

/** 토론 자료 '금리·물가·고용' 절 */
export function macroEventFacts(add: Add, asOf: string, m: MacroContext | null | undefined) {
  const sec = '금리·물가·고용'
  if (m?.fed) {
    add(sec, 'fed_rate', '연방기금금리 목표 범위 (%)', m.fed.upper, `${fmt(m.fed.lower, 2)}~${fmt(m.fed.upper, 2)}%`)
    const lc = m.fed.lastChange
    if (lc) add(sec, 'fed_last_change', '마지막 금리 변경', lc.delta,
      `${lc.date} ${lc.delta > 0 ? '인상' : '인하'} ${fmt(Math.abs(lc.delta), 2)}%p`)
  }
  const f = nextFomc(asOf)
  if (f) add(sec, 'fomc_next', '다음 FOMC 금리 결정일까지 (달력일)', daysBetween(asOf, f.date),
    `${f.date}, ${daysBetween(asOf, f.date)}일 뒤${f.sep ? ' (경제 전망 발표 동반)' : ''}`)
  if (m?.cpi) add(sec, 'cpi_yoy', `CPI 전년 대비 (${m.cpi.month})`, m.cpi.yoy, `${fmt(m.cpi.yoy, 1)}%`)
  if (m?.coreCpi) add(sec, 'core_cpi_yoy', `근원 CPI 전년 대비 (${m.coreCpi.month})`, m.coreCpi.yoy, `${fmt(m.coreCpi.yoy, 1)}%`)
  if (m?.unrate) add(sec, 'unrate', `실업률 (${m.unrate.month}, 직전 달 대비)`, m.unrate.value,
    `${fmt(m.unrate.value, 1)}% (${signed(m.unrate.value - m.unrate.prev, 1)}%p)`)
  if (m?.payrolls) add(sec, 'payrolls', `비농업 고용 전월 대비 (${m.payrolls.month}, 천 명)`, m.payrolls.change,
    `${signed(m.payrolls.change, 0)}천 명`)
  const release = (id: string, name: string, dates: string[], last: string | undefined, guess: typeof nextCpi) => {
    const official = dates.find((d) => d > asOf)
    const d = official ?? (last ? guess(last, asOf) : null)
    if (!d) return
    const n = daysBetween(asOf, d)
    add(sec, id, `다음 ${name} 발표까지 (달력일${official ? '' : ', 추정'})`, n, official ? `${d}, ${n}일 뒤` : `${d} 무렵, 약 ${n}일 뒤 (추정)`)
  }
  release('cpi_next', 'CPI', CPI, m?.releases?.cpi?.[0], nextCpi)
  release('jobs_next', '고용지표', JOBS, m?.releases?.jobs?.[0], nextJobs)
}
