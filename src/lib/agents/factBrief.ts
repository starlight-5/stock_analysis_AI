/**
 * 토론 공통 자료(fact brief). 분석가·사회자가 쓸 수 있는 숫자는 모두 여기서 나온다.
 * 각 사실은 id 가 있고, 화면에 보이는 표기(text)가 정해져 있다. 환각률은 이 표기에 없는 숫자를 센다.
 */
import { computeIndicators } from '@/lib/ml/indicators'
import { earningsFeatures, type MarketInput, type SeriesInput } from '@/lib/ml/features'
import { macroEventFacts, type MacroContext } from './macroEvents'
import { companyFacts, type Headline, type Outlook } from './companyNews'

export interface Fact {
  id: string
  section: string
  label: string
  /** 계산 값 (단위는 label 에 적힌 그대로) */
  value: number | string
  /** 자료에 보이는 표기 */
  text: string
}

export interface FactBrief {
  ticker: string
  asOf: string
  isEtf: boolean
  facts: Fact[]
}

export interface Fundamentals {
  revenue_ttm: number | null
  ni_ttm: number | null
  eps_ttm: number | null
  market_cap: number | null
}

export interface ModelProbs {
  up: number
  flat: number
  down: number
}

/** 서빙 모델 과거 성적 (ml/artifacts/report_v1_m2.md, 2019~2026 워크포워드). 확률을 보여 줄 때 함께 적는다. */
export const MODEL_TRACK = { version: 'v1_m2', buyPrecision: 36.1, dailyBuyBaseline: 31.3, horizon: 10, k: 2, m: 1 }

// ── 표기 ─────────────────────────────────────────────────────────────
const ok = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x)
const num = (x: number, d: number) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (x: number, d = 1) => `${x > 0 ? '+' : ''}${num(x, d)}%`
const usd = (x: number, d = 2) => `${num(x, d)}달러`
const bn = (x: number) => (Math.abs(x) >= 1e12 ? `${num(x / 1e12, 2)}조 달러` : `${num(x / 1e8, 0)}억 달러`)

function sma(x: number[], end: number, n: number): number {
  if (end + 1 < n) return Number.NaN
  let s = 0
  for (let i = end - n + 1; i <= end; i++) s += x[i]
  return s / n
}

function lastFinite(x: number[]): number {
  for (let i = x.length - 1; i >= 0; i--) if (Number.isFinite(x[i])) return x[i]
  return Number.NaN
}

const ret = (x: number[], t: number, n: number) => (t - n >= 0 ? (x[t] / x[t - n] - 1) * 100 : Number.NaN)

// ── 만들기 ───────────────────────────────────────────────────────────
type Add = (section: string, id: string, label: string, value: number | string, text: string) => void
interface Ctx { s: SeriesInput; c: number[]; t: number; asOf: string; ind: ReturnType<typeof computeIndicators> }

function priceFacts(add: Add, { c, t, asOf }: Ctx) {
  add('가격', 'close', `종가 (${asOf})`, c[t], usd(c[t]))
  for (const n of [5, 20, 60, 250]) add('가격', `ret${n}`, `${n}거래일 수익률`, ret(c, t, n), pct(ret(c, t, n)))
  if (t >= 249) {
    const win = c.slice(t - 249, t + 1)
    const hi = Math.max(...win)
    const lo = Math.min(...win)
    add('가격', 'hi250', '250거래일 최고 종가', hi, usd(hi))
    add('가격', 'lo250', '250거래일 최저 종가', lo, usd(lo))
    add('가격', 'from_hi250', '250거래일 최고 종가 대비', (c[t] / hi - 1) * 100, pct((c[t] / hi - 1) * 100))
  }
  for (const n of [20, 60, 200]) {
    const d = (c[t] / sma(c, t, n) - 1) * 100
    add('가격', `ma${n}_dist`, `${n}일 이동평균 대비`, d, pct(d))
  }
}

function technicalFacts(add: Add, { s, c, t, ind }: Ctx) {
  add('기술 지표', 'rsi14', 'RSI(14)', ind.rsi[t], num(ind.rsi[t], 1))
  add('기술 지표', 'adx14', 'ADX(14)', ind.adx[t], num(ind.adx[t], 1))
  add('기술 지표', 'plus_di', '+DI(14)', ind.plusDi[t], num(ind.plusDi[t], 1))
  add('기술 지표', 'minus_di', '−DI(14)', ind.minusDi[t], num(ind.minusDi[t], 1))
  add('기술 지표', 'atr14', 'ATR(14)', ind.atr[t], usd(ind.atr[t]))
  add('기술 지표', 'atr_pct', 'ATR(14) ÷ 종가', (ind.atr[t] / c[t]) * 100, `${num((ind.atr[t] / c[t]) * 100, 1)}%`)
  const vr = s.volume[t] / sma(s.volume, t, 20)
  add('기술 지표', 'vol_ratio20', '거래량 ÷ 20일 평균 거래량', vr, `${num(vr, 2)}배`)
}

const FUND = '재무 (최근 4분기 합, SEC 공시 기준)'

function fundamentalFacts(add: Add, { s, t }: Ctx, fd?: Fundamentals) {
  add(FUND, 'per', 'PER', s.per[t], `${num(s.per[t], 1)}배`)
  add(FUND, 'roe', 'ROE', s.roe[t] * 100, `${num(s.roe[t] * 100, 1)}%`)
  add(FUND, 'ps', 'PSR (주가매출비율)', s.ps[t], `${num(s.ps[t], 1)}배`)
  if (!fd) return
  const rows: [keyof Fundamentals, string, (x: number) => string][] = [
    ['market_cap', '시가총액', bn], ['revenue_ttm', '매출', bn], ['ni_ttm', '순이익', bn], ['eps_ttm', '주당순이익(EPS)', (x) => usd(x)],
  ]
  for (const [id, label, fmt] of rows) {
    const v = fd[id]
    if (ok(v)) add(FUND, id, label, v, fmt(v))
  }
}

function earningsFacts(add: Add, { s, t, asOf }: Ctx) {
  const last = s.earningsReactDates.filter((d) => d <= asOf).at(-1)
  if (!last) return
  add('실적 발표', 'earn_last', '최근 실적 발표 반응일 (8-K 2.02 공시 기준)', last, last)
  const [since, next] = earningsFeatures(s.date, s.earningsReactDates)[t]
  const days = Math.round(since * 63)
  add('실적 발표', 'earn_since', '최근 실적 발표 후 지난 거래일', days, `${days}거래일`)
  const nx = Math.round(next * 91)
  add('실적 발표', 'earn_next', '다음 실적 발표까지 추정 일수 (과거 간격 중앙값 기준, 달력일)', nx, `약 ${nx}일`)
}

function macroFacts(add: Add, { s, c, t, asOf }: Ctx, ticker: string, market: MarketInput | null) {
  const vix = lastFinite(s.vix)
  const us10y = lastFinite(s.us10y)
  add('거시·시장', 'vix', 'VIX (전일)', vix, num(vix, 2))
  add('거시·시장', 'us10y', '미국 10년물 국채 금리 (전일)', us10y, `${num(us10y, 2)}%`)
  const mt = market ? market.date.lastIndexOf(asOf) : -1
  if (!market || mt < 0) return
  const mc = market.close
  const d200 = (mc[mt] / sma(mc, mt, 200) - 1) * 100
  add('거시·시장', 'spy_ma200', 'SPY(S&P 500 추종 ETF) 200일 이동평균 대비', d200, pct(d200))
  add('거시·시장', 'spy_ret20', 'SPY 20거래일 수익률', ret(mc, mt, 20), pct(ret(mc, mt, 20)))
  if (ticker === 'SPY') return
  const rel = ret(c, t, 20) - ret(mc, mt, 20)
  add('거시·시장', 'rel_ret20', '20거래일 수익률 − SPY 20거래일 수익률', rel, `${rel > 0 ? '+' : ''}${num(rel, 1)}%p`)
}

function modelFacts(add: Add, { c, t, ind }: Ctx, p: ModelProbs) {
  const atr = ind.atr[t]
  const desc = `10거래일 안에 목표가(+2×ATR)와 손절가(−1×ATR) 중 무엇에 먼저 닿는지 분류 (모델 ${MODEL_TRACK.version})`
  const sec = '딥러닝 타점 모델'
  const pctText = (x: number) => `${num(x, 1)}%`
  add(sec, 'model_desc', '모델 설명', desc, desc)
  add(sec, 'target_price', '목표가 (종가 + 2×ATR)', c[t] + 2 * atr, usd(c[t] + 2 * atr))
  add(sec, 'stop_price', '손절가 (종가 − 1×ATR)', c[t] - atr, usd(c[t] - atr))
  add(sec, 'p_up', '목표가 먼저 닿을 확률', p.up * 100, pctText(p.up * 100))
  add(sec, 'p_flat', '10거래일 동안 둘 다 안 닿을 확률', p.flat * 100, pctText(p.flat * 100))
  add(sec, 'p_down', '손절가 먼저 닿을 확률', p.down * 100, pctText(p.down * 100))
  add(sec, 'model_precision', '과거 매수 신호 적중률 (2019~2026 검증)', MODEL_TRACK.buyPrecision, pctText(MODEL_TRACK.buyPrecision))
  add(sec, 'baseline_precision', '같은 기간 매일 매수했을 때 적중률', MODEL_TRACK.dailyBuyBaseline, pctText(MODEL_TRACK.dailyBuyBaseline))
}

export function buildFactBrief(args: {
  ticker: string
  series: SeriesInput
  market: MarketInput | null
  fundamentals?: Fundamentals
  prediction?: ModelProbs | null
  /** 금리·물가·고용 요약 (없으면 FOMC 일정만) */
  macro?: MacroContext | null
  /** 회사가 밝힌 실적 전망, 최근 기사 제목 (토론 전용) */
  outlook?: Outlook | null
  news?: Headline[]
}): FactBrief {
  const { ticker, series: s, market, fundamentals, prediction, macro, outlook, news } = args
  const t = s.close.length - 1
  const ctx: Ctx = { s, c: s.close, t, asOf: s.date[t], ind: computeIndicators(s.high, s.low, s.close, s.volume) }
  const facts: Fact[] = []
  const add: Add = (section, id, label, value, text) => {
    if (typeof value === 'number' && !Number.isFinite(value)) return
    facts.push({ id, section, label, value, text })
  }
  priceFacts(add, ctx)
  technicalFacts(add, ctx)
  if (!s.isEtf) {
    fundamentalFacts(add, ctx, fundamentals)
    earningsFacts(add, ctx)
  }
  companyFacts(add, ctx.asOf, outlook, news)
  macroFacts(add, ctx, ticker, market)
  macroEventFacts(add, ctx.asOf, macro)
  if (prediction) modelFacts(add, ctx, prediction)
  return { ticker, asOf: ctx.asOf, isEtf: s.isEtf, facts }
}

/** 프롬프트에 넣는 자료 본문 */
export function briefText(b: FactBrief): string {
  const lines = [`# 공통 자료: ${b.ticker}${b.isEtf ? ' (ETF)' : ''}, 기준일 ${b.asOf}`]
  let sec = ''
  for (const f of b.facts) {
    if (f.section !== sec) {
      sec = f.section
      lines.push('', `## ${sec}`)
    }
    lines.push(f.id === 'model_desc' ? `- [${f.id}] ${f.text}` : `- [${f.id}] ${f.label}: ${f.text}`)
  }
  return lines.join('\n')
}
