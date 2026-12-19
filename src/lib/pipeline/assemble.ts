/**
 * DB 행 → 종목별 입력(BriefInput). ml/scripts/export_brief_input.py 와 같은 형태로 만든다.
 *
 * - 거시(VIX·10년물): 그날 '이전' 날짜의 값 (FRED 는 다음 날 공개) — stockml.dataset.merge_macro 와 같음
 * - PER·ROE·PS: 거래일마다 저장한 point-in-time 재무(ml_fundamental) + 그날 원주가·분할 보정 주식 수
 *   — stockml.collect.edgar.point_in_time 과 같은 식
 */
import type { BriefInput } from '@/lib/agents/prepare'
import { isEtf } from './universe'

export interface PriceLike {
  date: string; open: number; high: number; low: number; close: number; volume: number
  closeRaw: number; splitFactor: number
}
export interface MacroRow { date: string; vix: number | null; us10y: number | null }
export interface FundRow {
  date: string; niTtm: number | null; revenueTtm: number | null; epsTtm: number | null
  equity: number | null; shares: number | null; sharesEnd: string | null
}

/** 각 날짜에 대해 그 날짜보다 '앞선' 마지막 거시 값 */
export function macroAsOf(dates: string[], macro: MacroRow[]): { vix: (number | null)[]; us10y: (number | null)[] } {
  const m = [...macro].sort((a, b) => a.date.localeCompare(b.date))
  const vix: (number | null)[] = []
  const us10y: (number | null)[] = []
  let k = -1
  for (const d of dates) {
    while (k + 1 < m.length && m[k + 1].date < d) k++
    vix.push(k >= 0 ? m[k].vix : null)
    us10y.push(k >= 0 ? m[k].us10y : null)
  }
  return { vix, us10y }
}

const pos = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0

/** 날짜별 시가총액·PER·ROE·PS */
export function valuation(prices: PriceLike[], fund: Map<string, FundRow>) {
  const cum: number[] = []
  prices.forEach((p, i) => cum.push((i ? cum[i - 1] : 1) * (p.splitFactor || 1)))
  const dates = prices.map((p) => p.date)
  const lastIdxAtOrBefore = (d: string) => {
    let lo = 0
    let hi = dates.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (dates[mid] <= d) lo = mid + 1; else hi = mid }
    return lo - 1
  }
  return prices.map((p, i) => {
    const f = fund.get(p.date)
    const roe = f && pos(f.equity) && f.niTtm != null && Number.isFinite(f.niTtm) ? f.niTtm / f.equity : null
    if (!f || !pos(f.shares) || !f.sharesEnd) return { mc: null, per: null, roe, ps: null, f }
    const idx = lastIdxAtOrBefore(f.sharesEnd)
    const base = idx >= 0 ? cum[idx] : 1
    const mc = p.closeRaw * f.shares * (cum[i] / base)
    return {
      mc,
      per: pos(f.niTtm) ? mc / f.niTtm : null,
      roe,
      ps: pos(f.revenueTtm) ? mc / f.revenueTtm : null,
      f,
    }
  })
}

export function assembleInput(args: {
  ticker: string
  prices: PriceLike[]   // 날짜 오름차순, 마지막이 기준일
  spy: PriceLike[]
  macro: MacroRow[]
  fund: FundRow[]
  earnings: string[]
}): BriefInput {
  const { ticker, prices, spy, macro } = args
  const dates = prices.map((p) => p.date)
  const asOf = dates.at(-1)!
  const m = macroAsOf(dates, macro)
  const etf = isEtf(ticker)
  const val = etf ? prices.map(() => ({ mc: null, per: null, roe: null, ps: null, f: undefined })) : valuation(prices, new Map(args.fund.map((f) => [f.date, f])))
  const spyRows = spy.filter((p) => p.date <= asOf)
  const sm = macroAsOf(spyRows.map((p) => p.date), macro)
  const last = val.at(-1)!
  return {
    ticker,
    as_of: asOf,
    series: {
      date: dates,
      open: prices.map((p) => p.open), high: prices.map((p) => p.high), low: prices.map((p) => p.low),
      close: prices.map((p) => p.close), volume: prices.map((p) => p.volume),
      vix: m.vix, us10y: m.us10y,
      per: val.map((v) => v.per), roe: val.map((v) => v.roe), ps: val.map((v) => v.ps),
      is_etf: etf,
      earnings_react_dates: [...new Set(args.earnings)].filter((d) => d <= asOf).sort((a, b) => a.localeCompare(b)),
    },
    market: { date: spyRows.map((p) => p.date), close: spyRows.map((p) => p.close), vix: sm.vix },
    fundamentals: {
      revenue_ttm: last.f?.revenueTtm ?? null, ni_ttm: last.f?.niTtm ?? null,
      eps_ttm: last.f?.epsTtm ?? null, market_cap: last.mc,
    },
  }
}
