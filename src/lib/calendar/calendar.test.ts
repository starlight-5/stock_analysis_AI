import { describe, expect, it } from 'vitest'
import { calendarAlerts, type AlertInput } from './alerts'
import { earningsEvents, macroEvents, nyToday, toKst, type Filing } from './events'
import { gdpLabel } from './schedule'

const f = (ticker: string, at: string, reactDate = at.slice(0, 10)): Filing => ({ ticker, reactDate, accepted: new Date(`${at}Z`) })
const none = new Set<string>()

describe('캘린더 일정', () => {
  it('미 동부 시각을 한국 시각으로 (서머타임 포함)', () => {
    expect(toKst('2027-01-13', '08:30')).toBe('1월 13일 22:30')
    expect(toKst('2027-07-14', '08:30')).toBe('7월 14일 21:30')
    expect(toKst('2027-01-27', '14:00')).toBe('1월 28일 04:00')
    expect(toKst('2027-03-17', '14:00')).toBe('3월 18일 03:00')
  })
  it('뉴욕 날짜', () => expect(nyToday(new Date('2026-12-23T03:00:00Z'))).toBe('2026-12-22'))
  it('지표는 모두 평일이고 GDP 차례가 공식 일정과 맞는다', () => {
    for (const e of macroEvents()) expect([0, 6]).not.toContain(new Date(`${e.date}T00:00:00Z`).getUTCDay())
    expect(gdpLabel(0)).toBe('2026년 3분기 확정치')
    expect(gdpLabel(1)).toBe('2026년 4분기 속보치')
    expect(gdpLabel(4)).toBe('2027년 1분기 속보치')
    expect(gdpLabel(12)).toBe('2027년 3분기 확정치')
  })
  it('실적 예상일은 작년 같은 분기 + 52주, 시간대도 이어받는다', () => {
    const ev = earningsEvents([f('AAPL', '2026-01-29T16:30:33', '2026-01-30')], '2026-12-22', new Set(['AAPL']))
    expect(ev).toEqual([expect.objectContaining({ date: '2027-01-28', ticker: 'AAPL', estimated: true, session: 'post', mine: true })])
  })
  it('예고성 공시, 몰려 저장된 옛 공시, GOOG 는 뺀다', () => {
    const ev = earningsEvents([
      f('TSLA', '2026-01-02T09:00:00'), f('TSLA', '2026-01-28T16:05:00'),
      f('TSLA', '2004-10-13T16:00:00', '2025-01-20'), f('GOOG', '2026-02-04T16:00:00'),
    ], '2026-12-22', none)
    expect(ev.map((e) => e.date)).toEqual(['2027-01-27'])
  })
  it('실제 발표가 나오면 예상이 사라진다', () => {
    const ev = earningsEvents([f('JPM', '2026-01-13T06:41:00'), f('JPM', '2027-01-14T06:41:00')], '2027-01-14', none)
    expect(ev.filter((e) => e.date < '2027-06-01')).toEqual([expect.objectContaining({ date: '2027-01-14', session: 'pre' })])
    expect(ev.find((e) => e.date === '2027-01-14')?.estimated).toBeUndefined()
  })
})

describe('관리 화면 알림', () => {
  const now = new Date('2026-12-22T12:00:00Z')
  const ok: AlertInput = {
    today: '2026-12-22', now, syncedAt: new Date('2026-12-21T21:30:00Z'), lastFiling: new Date('2026-12-17T16:00:00Z'),
    releases: { cpi: ['2026-12-10', '2026-11-10'], jobs: ['2026-12-04', '2026-11-06'] },
  }
  const ids = (x: Partial<AlertInput>) => calendarAlerts({ ...ok, ...x }).map((a) => a.id)
  it('지금은 알림이 없다', () => expect(ids({})).toEqual([]))
  it('일정이 한 달 안에 끝나면 알린다', () => {
    expect(ids({ today: '2027-11-01' })).toEqual([])
    expect(ids({ today: '2027-11-15' })).toEqual(['cpi-ending', 'jobs-ending', 'ppi-ending'])
    expect(ids({ today: '2027-12-01' })).toContain('pce-ending')
    expect(ids({ today: '2028-01-05' })).toContain('fomc-ending')
  })
  it('실제 발표일이 다르면 알린다', () => {
    expect(ids({ releases: { cpi: ['2027-01-15'], jobs: ['2027-01-08'] } })).toEqual(['cpi-moved'])
  })
  it('자동 갱신이 멈추면 알린다. 주말은 괜찮다', () => {
    expect(ids({ syncedAt: new Date('2026-12-18T21:30:00Z') })).toEqual([])
    expect(ids({ syncedAt: new Date('2026-12-15T21:30:00Z') })).toEqual(['sync-stale'])
    expect(ids({ syncedAt: null, lastFiling: null })).toEqual(['sync-stale', 'filing-stale'])
  })
})
