/**
 * Tiingo 일봉 (무료 플랜: 시간당 50회, 하루 1,000회, 개인 내부 사용만).
 * 배당·분할이 생기면 과거 수정주가가 모두 바뀌므로, 날마다 종목당 1회로 창 전체(약 700일)를 다시 받는다.
 */
import { toTiingo } from './universe'

export class RateLimited extends Error {}

export interface PriceRow {
  ticker: string; date: string
  open: number; high: number; low: number; close: number; volume: number
  closeRaw: number; divCash: number; splitFactor: number
}

interface TiingoBar {
  date: string; close: number; adjOpen: number; adjHigh: number; adjLow: number; adjClose: number
  adjVolume: number; divCash: number; splitFactor: number
}

export async function fetchWindow(ticker: string, start: string, token: string): Promise<PriceRow[]> {
  const url = `https://api.tiingo.com/tiingo/daily/${toTiingo(ticker)}/prices?startDate=${start}&format=json&resampleFreq=daily`
  const r = await fetch(url, { headers: { Authorization: `Token ${token}` }, signal: AbortSignal.timeout(30_000) })
  const body = await r.text()
  if (r.status === 429 || /limit/i.test(body.slice(0, 300)) && !body.startsWith('[')) throw new RateLimited(body.slice(0, 200))
  if (!r.ok) throw new Error(`Tiingo ${ticker} ${r.status}: ${body.slice(0, 200)}`)
  const bars = JSON.parse(body) as TiingoBar[]
  if (!Array.isArray(bars)) throw new Error(`Tiingo ${ticker}: 예상치 못한 응답`)
  return bars
    .filter((b) => [b.adjOpen, b.adjHigh, b.adjLow, b.adjClose, b.close].every(Number.isFinite))
    .map((b) => ({
      ticker, date: b.date.slice(0, 10),
      open: b.adjOpen, high: b.adjHigh, low: b.adjLow, close: b.adjClose, volume: b.adjVolume ?? 0,
      closeRaw: b.close, divCash: b.divCash ?? 0, splitFactor: b.splitFactor ?? 1,
    }))
}
