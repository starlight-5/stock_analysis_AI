/**
 * 종목 입력(가격·재무·시장) → 딥러닝 예측 → 공통 자료.
 * 입력 형식은 ml/scripts/export_brief_input.py 출력과 같다 (5단계에서는 DB 에서 같은 형태로 읽는다).
 */
import { buildFeatures, modelInput, type MarketInput, type SeriesInput } from '@/lib/ml/features'
import { loadModel, predict } from '@/lib/ml/model'
import { buildFactBrief, type FactBrief, type Fundamentals, type ModelProbs } from './factBrief'

type Num = number | null
export interface BriefInput {
  ticker: string
  as_of: string
  series: {
    date: string[]; open: Num[]; high: Num[]; low: Num[]; close: Num[]; volume: Num[]
    vix: Num[]; us10y: Num[]; per: Num[]; roe: Num[]; ps: Num[]
    is_etf: boolean; earnings_react_dates: string[]
  }
  market: { date: string[]; close: Num[]; vix: Num[] }
  fundamentals: Fundamentals
}

const nan = (a: Num[]) => a.map((x) => (x === null ? NaN : x))

export function toSeries(x: BriefInput): { series: SeriesInput; market: MarketInput } {
  const s = x.series
  return {
    series: {
      date: s.date, open: nan(s.open), high: nan(s.high), low: nan(s.low), close: nan(s.close), volume: nan(s.volume),
      vix: nan(s.vix), us10y: nan(s.us10y), per: nan(s.per), roe: nan(s.roe), ps: nan(s.ps),
      isEtf: s.is_etf, earningsReactDates: s.earnings_react_dates,
    },
    market: { date: x.market.date, close: nan(x.market.close), vix: nan(x.market.vix) },
  }
}

/** 마지막 날이 예측 가능한 날이면 확률을, 아니면 null 을 돌려준다. */
export async function predictLast(series: SeriesInput, market: MarketInput): Promise<ModelProbs | null> {
  const { norm } = await loadModel()
  const f = buildFeatures(series, market, norm.daily_window, norm.weekly_window)
  const t = series.close.length - 1
  if (!f.valid[t]) return null
  const [p] = await predict([modelInput(f, t, norm)])
  return { up: p.up, flat: p.flat, down: p.down }
}

export async function prepareBrief(x: BriefInput, withModel = true): Promise<FactBrief> {
  const { series, market } = toSeries(x)
  const prediction = withModel ? await predictLast(series, market) : null
  return buildFactBrief({ ticker: x.ticker, series, market, fundamentals: x.fundamentals, prediction })
}
