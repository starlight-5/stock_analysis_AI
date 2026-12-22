import { describe, expect, it } from 'vitest'
import { macroEventFacts, nextCpi, nextFomc, nextJobs, type MacroContext } from './macroEvents'

describe('금리·물가·고용 일정', () => {
  it('다음 FOMC 는 같은 날을 빼고 다음 결정일', () => {
    expect(nextFomc('2026-12-21')).toEqual({ date: '2027-01-27', sep: false })
    expect(nextFomc('2027-03-17')).toEqual({ date: '2027-04-28', sep: false })
    expect(nextFomc('2027-03-16')?.sep).toBe(true)
  })
  it('고용지표는 다음 달 첫 금요일 (1일이면 둘째 금요일)', () => {
    expect(nextJobs('2026-12-04', '2026-12-21')).toBe('2027-01-08') // 1/1 금요일(휴일) → 한 주 뒤
    expect(nextJobs('2026-11-06', '2026-12-21')).toBe('2027-01-08')
    expect(nextJobs('2027-01-08', '2027-01-10')).toBe('2027-02-05')
  })
  it('CPI 는 다음 달 같은 날짜쯤, 주말이면 다음 평일', () => {
    expect(nextCpi('2026-12-10', '2026-12-21')).toBe('2027-01-11') // 1/10 일요일 → 월요일
    expect(nextCpi('2026-11-10', '2026-12-21')).toBe('2027-01-11')
  })
  it('자료 사실로 바뀐다', () => {
    const m: MacroContext = {
      fed: { upper: 4.25, lower: 4, asOf: '2026-12-20', lastChange: { date: '2026-12-10', delta: 0.25 } },
      cpi: { yoy: 3.73, month: '2026-11' }, unrate: { value: 4, prev: 4.1, month: '2026-11' },
      payrolls: { change: -6, month: '2026-11' }, releases: { cpi: ['2026-12-10'], jobs: ['2026-12-04'] },
    }
    const out: Record<string, string> = {}
    macroEventFacts((_s, id, _l, _v, text) => { out[id] = text }, '2026-12-21', m)
    expect(out.fed_rate).toBe('4.00~4.25%')
    expect(out.fed_last_change).toBe('2026-12-10 인상 0.25%p')
    expect(out.fomc_next).toBe('2027-01-27, 37일 뒤')
    expect(out.unrate).toBe('4.0% (−0.1%p)')
    expect(out.payrolls).toBe('−6천 명')
    expect(out.cpi_next).toBe('2027-01-13, 23일 뒤')
    expect(out.jobs_next).toBe('2027-01-08, 18일 뒤')
  })
  it('공식 일정이 끝나면 직전 발표일로 추정한다', () => {
    const out: Record<string, string> = {}
    macroEventFacts((_s, id, _l, _v, text) => { out[id] = text }, '2027-12-20', { releases: { cpi: ['2027-12-10'] } })
    expect(out.cpi_next).toContain('추정')
    expect(out.jobs_next).toBeUndefined()
  })
  it('요약이 없어도 발표 일정은 들어간다', () => {
    const ids: string[] = []
    macroEventFacts((_s, id) => { ids.push(id) }, '2026-12-21', null)
    expect(ids).toEqual(['fomc_next', 'cpi_next', 'jobs_next'])
  })
})
