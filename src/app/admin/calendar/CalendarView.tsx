'use client'
/**
 * CalendarView — 한 달 달력 + 고른 날의 일정.
 * 칸에는 지표 이름, 내 종목(관심·보유), 나머지 실적 개수만 적고 자세한 것은 고른 날 목록에 둔다.
 * 날짜는 미국 기준이다. 지표에는 한국 시각을 함께 적는다.
 */
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Btn, PageShell, SegTabs } from '@/components/ui'
import CalendarAlerts from '@/components/CalendarAlerts'
import type { CalEvent } from '@/lib/calendar/events'
import type { CalAlert } from '@/lib/calendar/alerts'
import { FIRST_MONTH } from '@/lib/calendar/schedule'
import './calendar.css'

export interface CalendarData { today: string; events: CalEvent[]; alerts: CalAlert[] }
type Filter = 'all' | 'macro' | 'earnings' | 'mine'

const LAST_MONTH = '2027-12'
const WEEK = ['일', '월', '화', '수', '목', '금', '토']
const SHORT: Record<string, string> = { fomc: 'FOMC', cpi: 'CPI', jobs: '고용', ppi: 'PPI', pce: 'PCE' }
const SESSION = { pre: '장 시작 전', mid: '장 마감 전', post: '장 마감 후' }

const shift = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()
const label = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEK[dow(d)]})`

export default function CalendarView({ data }: { data: CalendarData }) {
  const { today, events, alerts } = data
  const router = useRouter()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState(today)
  const [filter, setFilter] = useState<Filter>('all')

  const byDay = useMemo(() => {
    const m = new Map<string, CalEvent[]>()
    for (const e of events) {
      if (filter === 'macro' && e.kind === 'earnings') continue
      if (filter === 'earnings' && e.kind !== 'earnings') continue
      if (filter === 'mine' && !e.mine) continue
      m.set(e.date, [...(m.get(e.date) ?? []), e])
    }
    return m
  }, [events, filter])

  const nextMacro = events.find((e) => e.kind !== 'earnings' && e.date >= today)
  const nextMine = events.find((e) => e.mine && e.date >= today)

  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
  const cells: (string | null)[] = [
    ...Array<null>(dow(`${month}-01`)).fill(null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ]
  while (cells.length % 7) cells.push(null)

  const go = (to: string) => {
    setMonth(to)
    setPicked(to === today.slice(0, 7) ? today : [...byDay.keys()].filter((d) => d.startsWith(to)).sort()[0] ?? `${to}-01`)
  }
  const list = byDay.get(picked) ?? []
  const macro = list.filter((e) => e.kind !== 'earnings')
  const earn = list.filter((e) => e.kind === 'earnings')

  return (
    <PageShell
      kicker="실적·지표 캘린더, 날짜는 미국 기준"
      title={nextMacro ? `다음 지표 발표는 ${label(nextMacro.date)} ${nextMacro.title}입니다.` : '예정된 지표 발표가 없습니다.'}
      subtitle={nextMine && `내 종목 중에서는 ${nextMine.title}의 실적이 ${label(nextMine.date)}${nextMine.estimated ? '쯤 나올 것으로 예상됩니다.' : '에 나옵니다.'}`}
    >
      <CalendarAlerts alerts={alerts} />
      <div className="cal-bar">
        <div className="cal-month">
          <Btn variant="line" aria-label="이전 달" disabled={month <= FIRST_MONTH} onClick={() => go(shift(month, -1))}>‹</Btn>
          <h2 className="bf-num" aria-live="polite">{month.slice(0, 4)}년 {Number(month.slice(5))}월</h2>
          <Btn variant="line" aria-label="다음 달" disabled={month >= LAST_MONTH} onClick={() => go(shift(month, 1))}>›</Btn>
          {month !== today.slice(0, 7) && <Btn variant="line" onClick={() => go(today.slice(0, 7))}>이번 달</Btn>}
        </div>
        <SegTabs value={filter} onChange={setFilter} options={[
          { key: 'all', label: '전체' }, { key: 'macro', label: '지표' },
          { key: 'earnings', label: '실적' }, { key: 'mine', label: '내 종목' },
        ]} />
      </div>

      <div className="cal-layout">
        <div className="cal-grid">
          {WEEK.map((w) => <div key={w} className="cal-week">{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} className="cal-cell cal-blank" />
            const ev = byDay.get(d) ?? []
            const m = ev.filter((e) => e.kind !== 'earnings')
            const mine = ev.filter((e) => e.mine)
            const rest = ev.length - m.length - mine.length
            const shown = mine.slice(0, 2)
            const more = rest + mine.length - shown.length
            return (
              <button
                key={d} onClick={() => setPicked(d)} aria-pressed={d === picked}
                aria-label={`${label(d)}, 일정 ${ev.length}개`}
                className={`cal-cell focusable${d === picked ? ' on' : ''}${d === today ? ' today' : ''}${d < today ? ' past' : ''}`}
              >
                <span className="cal-num bf-num">{Number(d.slice(8))}</span>
                {m.map((e) => <span key={e.kind} className={`cal-tag ${e.kind === 'fomc' ? 'fomc' : 'macro'}`}>{SHORT[e.kind]}</span>)}
                {shown.map((e) => <span key={e.ticker} className="cal-tag mine">{e.ticker}</span>)}
                {more > 0 && <span className="cal-more">실적 {more}</span>}
              </button>
            )
          })}
        </div>

        <aside className="cal-day" aria-live="polite">
          <h3>{label(picked)}{picked === today && <span>오늘</span>}</h3>
          {list.length === 0 && <p className="cal-empty">이날은 일정이 없습니다.</p>}
          {macro.map((e) => (
            <div key={e.kind} className="cal-macro">
              <b className={e.kind === 'fomc' ? 'fomc' : undefined}>{e.title}</b>
              <div>한국 시각 {e.kst}</div>
              {e.detail && <p>{e.detail}</p>}
            </div>
          ))}
          {(['pre', 'mid', 'post'] as const).map((s) => {
            const g = earn.filter((e) => e.session === s)
            if (!g.length) return null
            return (
              <div key={s} className="cal-earn">
                <h4>실적, {SESSION[s]} {g.length}개</h4>
                <div>
                  {g.map((e) => (
                    <button key={e.ticker} className={`cal-tk focusable${e.mine ? ' mine' : ''}`}
                      onClick={() => router.push(`/stock/${e.ticker!.replace('.', '-')}`)}>
                      {e.ticker}{e.estimated && <small>예상</small>}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </aside>
      </div>

      <p className="cal-note">
        ‘예상’은 작년 같은 분기 발표일에 52주를 더한 날입니다. 2026년 실제 발표일과 비교하면 57%가 같은 날, 96%가 7일 안이었습니다.
        실적은 종합 분석이 다루는 미국 대형주 100개만 나옵니다. 한국 종목과 그 밖의 종목은 없습니다.
      </p>
    </PageShell>
  )
}
