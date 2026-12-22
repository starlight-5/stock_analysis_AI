/**
 * 캘린더 일정 만들기: 지표 공식 일정 + 실적 발표(지난 것은 실제 공시, 앞으로는 예상).
 *
 * 실적 예상일 = 작년 같은 분기 발표일 + 52주(같은 요일). 회사가 날짜를 공시하는 무료 자료가 없어 추정한다.
 * 2026년 2~12월 실제 발표 352건으로 재 본 결과: 당일 57%, 1일 안 73%, 7일 안 96%.
 */
import { FOMC } from '@/lib/agents/macroEvents'
import { CPI, JOBS, PCE, PPI, FIRST_MONTH, gdpLabel } from './schedule'

export type MacroKind = 'fomc' | 'cpi' | 'jobs' | 'ppi' | 'pce'
export interface CalEvent {
  /** 미국 날짜 */
  date: string
  kind: MacroKind | 'earnings'
  title: string
  detail?: string
  /** 한국 시각 (지표만) */
  kst?: string
  ticker?: string
  /** 실적: 장 시작 전 / 장중 / 장 마감 후 */
  session?: 'pre' | 'mid' | 'post'
  estimated?: boolean
  mine?: boolean
}
export interface Filing { ticker: string; reactDate: string; accepted: Date }

const DAY = 86_400_000
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10)
const diff = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY)

/** 지금 뉴욕 날짜 */
export const nyToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

/** 미 동부 날짜·시각 → 한국 시각 문구. 서머타임을 반영한다. 예: ('2027-01-13', '08:30') → '1월 13일 22:30' */
export function toKst(date: string, time: string): string {
  const guess = Date.parse(`${date}T${time}:00Z`)
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(guess + 5 * 3_600_000))
  const off = hour === Number(time.slice(0, 2)) ? 5 : 4
  const k = new Date(guess + (off + 9) * 3_600_000)
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${k.toISOString().slice(11, 16)}`
}

export function macroEvents(): CalEvent[] {
  const at = (dates: string[], kind: MacroKind, title: string, detail: (i: number) => string): CalEvent[] =>
    dates.map((date, i) => ({ date, kind, title, detail: detail(i), kst: toKst(date, '08:30') }))
  return [
    ...FOMC.filter(([d]) => d >= `${FIRST_MONTH}-01`).map(([date, sep]): CalEvent => ({
      date, kind: 'fomc', title: 'FOMC 금리 결정', kst: toKst(date, '14:00'),
      detail: sep ? '경제 전망과 점도표도 함께 나옵니다' : undefined,
    })),
    ...at(CPI, 'cpi', 'CPI 소비자물가', () => '전달 소비자물가 상승률'),
    ...at(JOBS, 'jobs', '고용지표', () => '전달 비농업 고용과 실업률'),
    ...at(PPI, 'ppi', 'PPI 생산자물가', () => '전달 생산자물가 상승률'),
    ...at(PCE, 'pce', 'PCE 물가·GDP', (i) => `연준이 보는 물가 지표와 GDP ${gdpLabel(i)}`),
  ]
}

/** 예전 공시가 달력 첫날에 몰려 저장된 줄을 빼고, 실적 직전 45일 안의 예고성 공시(테슬라 인도량 등)를 뺀다. */
function cleanFilings(rows: Filing[]): Map<string, { date: string; session: CalEvent['session'] }[]> {
  const by = new Map<string, { date: string; session: CalEvent['session'] }[]>()
  for (const r of [...rows].sort((a, b) => a.accepted.getTime() - b.accepted.getTime())) {
    const date = r.accepted.toISOString().slice(0, 10) // 미 동부 시각이 그대로 저장돼 있다
    if (r.ticker === 'GOOG' || diff(date, r.reactDate) > 7) continue // GOOG 는 GOOGL 과 같은 발표
    const min = r.accepted.getUTCHours() * 60 + r.accepted.getUTCMinutes()
    const list = by.get(r.ticker) ?? []
    if (list.length && diff(list[list.length - 1].date, date) < 45) list.pop()
    list.push({ date, session: min >= 960 ? 'post' : min < 570 ? 'pre' : 'mid' })
    by.set(r.ticker, list)
  }
  return by
}

export function earningsEvents(rows: Filing[], today: string, mine: Set<string>): CalEvent[] {
  const out: CalEvent[] = []
  for (const [ticker, list] of cleanFilings(rows)) {
    const base = { kind: 'earnings' as const, title: ticker, ticker, mine: mine.has(ticker) }
    for (const f of list) {
      if (f.date >= `${FIRST_MONTH}-01`) out.push({ ...base, ...f })
      const est = addDays(f.date, 364)
      // 이미 발표했거나(예상일 앞뒤 14일) 예상일이 2주 넘게 지났으면 예상을 지운다
      if (est < addDays(today, -14) || list.some((x) => Math.abs(diff(x.date, est)) <= 14)) continue
      out.push({ ...base, date: est, session: f.session, estimated: true })
    }
  }
  return out
}

const ORDER: Record<CalEvent['kind'], number> = { fomc: 0, cpi: 1, jobs: 2, pce: 3, ppi: 4, earnings: 5 }
/** 날짜 → 지표 → 내 종목 → 나머지 종목 순서 */
export const sortEvents = (ev: CalEvent[]) => [...ev].sort((a, b) =>
  a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind]
  || Number(!!b.mine) - Number(!!a.mine) || a.title.localeCompare(b.title))
