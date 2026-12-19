/**
 * 서빙용 모델 입력 피처 — ml/stockml/features.py 를 그대로 옮긴 것 (공식: ml/SPEC.md '모델 입력').
 * Python 은 피처를 float32 로 저장한 뒤 정규화한다 → 여기서도 같은 단계에서 Math.fround 로 맞춘다.
 * 값이 없으면 NaN. 날짜는 'YYYY-MM-DD' (미국 거래일).
 */
import { computeIndicators, type Indicators } from './indicators'

export const DAILY = ['ret1', 'gap', 'body', 'range', 'atr_pct', 'rsi', 'adx', 'di_diff',
  'vol_ratio', 'obv_slope', 'ma20_dist', 'ma60_dist'] as const
export const WEEKLY = ['w_ret', 'w_range', 'w_vol_ratio', 'ma50_dist'] as const
export const BASE_STATIC = ['log_per', 'roe', 'log_ps', 'has_fund', 'vix', 'us10y', 'is_etf'] as const
export const MARKET = ['spy_ma200', 'spy_ret20', 'spy_vol20', 'vix_chg5', 'rel_ret20'] as const
export const EARN = ['earn_since', 'earn_next', 'earn_soon', 'has_earn'] as const
export const STATIC = [...BASE_STATIC, ...MARKET, ...EARN] as const

const VOL_LOOKBACK = 20
const EARN_STALE_DAYS = 200
const EARN_SOON_DAYS = 14

/** 한 종목 입력 (수정주가, 날짜 오름차순). 재무·거시가 없는 날은 NaN. */
export interface SeriesInput {
  date: string[]
  open: number[]
  high: number[]
  low: number[]
  close: number[]
  volume: number[]
  vix: number[]
  us10y: number[]
  per: number[]
  roe: number[]
  ps: number[]
  isEtf: boolean
  /** 실적 반응일 'YYYY-MM-DD' (ml/stockml/collect/earnings.py 규칙). ETF 는 빈 배열. */
  earningsReactDates: string[]
}

/** 시장(SPY) 입력: 수정 종가와 그 행의 vix (이미 하루 늦춘 값). */
export interface MarketInput {
  date: string[]
  close: number[]
  vix: number[]
}

// ── 작은 도구 ─────────────────────────────────────────────────────────
const nanArr = (n: number) => new Array<number>(n).fill(NaN)
const fin = (x: number) => (Number.isFinite(x) ? x : NaN)

function shift(x: number[], k: number): number[] {
  const out = nanArr(x.length)
  for (let i = k; i < x.length; i++) out[i] = x[i - k]
  return out
}

/** pandas rolling(n, min_periods=n).sum(): 창 안에 NaN 이 있으면 NaN. */
function rollingSum(x: number[], n: number): number[] {
  const out = nanArr(x.length)
  for (let i = n - 1; i < x.length; i++) {
    let s = 0
    let ok = true
    for (let j = i - n + 1; j <= i; j++) {
      if (Number.isNaN(x[j])) { ok = false; break }
      s += x[j]
    }
    if (ok) out[i] = s
  }
  return out
}

function sma(x: number[], n: number): number[] {
  return rollingSum(x, n).map((s) => s / n)
}

/** 모표준편차(ddof=0), 창 안 NaN 이 있으면 NaN. */
function rollingStd(x: number[], n: number): number[] {
  const out = nanArr(x.length)
  for (let i = n - 1; i < x.length; i++) {
    let s = 0
    let ok = true
    for (let j = i - n + 1; j <= i; j++) {
      if (Number.isNaN(x[j])) { ok = false; break }
      s += x[j]
    }
    if (!ok) continue
    const m = s / n
    let v = 0
    for (let j = i - n + 1; j <= i; j++) v += (x[j] - m) ** 2
    out[i] = Math.sqrt(v / n)
  }
  return out
}

/** 'YYYY-MM-DD' → 1970-01-01 부터 일수 (UTC). */
export function dayNumber(d: string): number {
  return Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000)
}

/** 그 주 월요일의 일수 (월~일 한 주). */
function weekKey(d: string): number {
  const dn = dayNumber(d)
  const wd = (new Date(dn * 86_400_000).getUTCDay() + 6) % 7 // 월=0 … 일=6
  return dn - wd
}

// ── 일봉 피처 [n, 12] ─────────────────────────────────────────────────
export function dailyFeatures(s: SeriesInput, ind: Indicators): number[][] {
  const { open: o, high: h, low: l, close: c, volume: v } = s
  const n = c.length
  const pc = shift(c, 1)
  const volSum = rollingSum(v, VOL_LOOKBACK)
  const obvChg = ind.obv.map((x, i) => (i >= VOL_LOOKBACK ? x - ind.obv[i - VOL_LOOKBACK] : NaN))
  const ma20 = sma(c, 20)
  const ma60 = sma(c, 60)
  const out: number[][] = []
  for (let i = 0; i < n; i++) {
    out.push([
      Math.log(c[i] / pc[i]),
      Math.log(o[i] / pc[i]),
      Math.log(c[i] / o[i]),
      (h[i] - l[i]) / c[i],
      ind.atr[i] / c[i],
      ind.rsi[i] / 100,
      ind.adx[i] / 100,
      (ind.plusDi[i] - ind.minusDi[i]) / 100,
      Math.log((v[i] + 1) / (volSum[i] / VOL_LOOKBACK + 1)),
      i < VOL_LOOKBACK ? NaN : volSum[i] > 0 ? obvChg[i] / volSum[i] : 0,
      c[i] / ma20[i] - 1,
      c[i] / ma60[i] - 1,
    ].map(fin))
  }
  return out
}

// ── 부분 주봉 피처 [n, 4] + 주 번호 ──────────────────────────────────
export function weeklyPartialFeatures(s: SeriesInput): { feats: number[][]; grp: number[] } {
  const { high: h, low: l, close: c, volume: v, date } = s
  const n = c.length
  const keys = date.map(weekKey)
  const grp: number[] = new Array(n)
  for (let i = 0; i < n; i++) grp[i] = i === 0 ? 0 : grp[i - 1] + (keys[i] !== keys[i - 1] ? 1 : 0)
  const lastIdx: number[] = []
  for (let i = 0; i < n; i++) lastIdx[grp[i]] = i
  const v60 = sma(v, 60)
  const ma50 = sma(c, 50)
  const feats: number[][] = []
  let wh = -Infinity
  let wl = Infinity
  let wsum = 0
  let cnt = 0
  for (let i = 0; i < n; i++) {
    if (i === 0 || grp[i] !== grp[i - 1]) { wh = -Infinity; wl = Infinity; wsum = 0; cnt = 0 }
    wh = Math.max(wh, h[i])
    wl = Math.min(wl, l[i])
    wsum += v[i]
    cnt += 1
    const pwc = grp[i] === 0 ? NaN : c[lastIdx[grp[i] - 1]]
    feats.push([
      Math.log(c[i] / pwc),
      (wh - wl) / c[i],
      Math.log((wsum / cnt + 1) / (v60[i] + 1)),
      c[i] / ma50[i] - 1,
    ].map(fin))
  }
  return { feats, grp }
}

// ── 정적 피처 ────────────────────────────────────────────────────────
const clip = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi)

export function baseStaticFeatures(s: SeriesInput): number[][] {
  return s.close.map((_, i) => {
    const per = s.per[i]
    const ps = s.ps[i]
    const roe = s.roe[i]
    return [
      per > 0 ? Math.log(clip(per, 1, 1000)) : NaN,
      Number.isNaN(roe) ? NaN : clip(roe, -1, 1),
      ps > 0 ? Math.log(clip(ps, 0.05, 200)) : NaN,
      Number.isFinite(roe) ? 1 : 0,
      s.vix[i],
      s.us10y[i],
      s.isEtf ? 1 : 0,
    ]
  })
}

/** SPY 로 날짜별 시장 국면 (spy_ma200, spy_ret20, spy_vol20, vix_chg5). */
export function marketTable(m: MarketInput): Map<string, number[]> {
  const c = m.close
  const lc = c.map(Math.log)
  const r1 = lc.map((x, i) => (i === 0 ? NaN : x - lc[i - 1]))
  const ma200 = sma(c, 200)
  const vol20 = rollingStd(r1, 20)
  const out = new Map<string, number[]>()
  m.date.forEach((d, i) => {
    out.set(d, [
      c[i] / ma200[i] - 1,
      i >= 20 ? lc[i] - lc[i - 20] : NaN,
      vol20[i],
      i >= 5 ? Math.log(m.vix[i] / m.vix[i - 5]) : NaN,
    ])
  })
  return out
}

export function marketRows(s: SeriesInput, table: Map<string, number[]>): number[][] {
  const lc = s.close.map(Math.log)
  return s.date.map((d, i) => {
    const mk = table.get(d) ?? [NaN, NaN, NaN, NaN]
    const rel = (i >= 20 ? lc[i] - lc[i - 20] : NaN) - mk[1]
    return [mk[0], mk[1], mk[2], mk[3], rel].map(fin)
  })
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y)
  const k = s.length >> 1
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2
}

/** (earn_since, earn_next, earn_soon, has_earn) — ml/stockml/features.py earnings_features 와 같다. */
export function earningsFeatures(dates: string[], reactDates: string[]): number[][] {
  const d = dates.map(dayNumber)
  const r = Array.from(new Set(reactDates.map(dayNumber))).sort((a, b) => a - b)
  const gaps = r.slice(1).map((x, i) => x - r[i])
  const lowerBound = (arr: number[], x: number) => {
    let lo = 0
    let hi = arr.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < x) lo = mid + 1; else hi = mid }
    return lo
  }
  const upperBound = (arr: number[], x: number) => {
    let lo = 0
    let hi = arr.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= x) lo = mid + 1; else hi = mid }
    return lo
  }
  return d.map((t, i) => {
    const k = upperBound(r, t) - 1
    if (k < 0) return [NaN, NaN, 0, 0]
    const last = r[k]
    const age = t - last
    if (!(age <= EARN_STALE_DAYS)) return [NaN, NaN, 0, 0]
    const since = i - lowerBound(d, last)
    let nxt = NaN
    if (k >= 1) nxt = clip(median(gaps.slice(Math.max(0, k - 4), k)) - age, -60, 120)
    return [since / 63, nxt / 91, Number.isFinite(nxt) && nxt <= EARN_SOON_DAYS ? 1 : 0, 1]
  })
}

// ── 묶기 ─────────────────────────────────────────────────────────────
export interface FeatureRows {
  indicators: Indicators
  daily: number[][]   // [n][12] float32 값
  weekly: number[][]  // [n][4]
  static: number[][]  // [n][16]
  /** 각 날의 주봉 창 행 번호 [n][52] (없으면 −1) */
  weeklyIndex: number[][]
  /** 창이 다 차서 예측할 수 있는 날 */
  valid: boolean[]
}

export function buildFeatures(s: SeriesInput, market: MarketInput | null, dailyWindow = 60, weeklyWindow = 52): FeatureRows {
  const n = s.close.length
  const ind = computeIndicators(s.high, s.low, s.close, s.volume)
  const f32 = (rows: number[][]) => rows.map((r) => r.map((x) => (Number.isNaN(x) ? NaN : Math.fround(x))))
  const daily = f32(dailyFeatures(s, ind))
  const { feats: wk, grp } = weeklyPartialFeatures(s)
  const weekly = f32(wk)
  const mrows = market ? marketRows(s, marketTable(market)) : s.close.map(() => [NaN, NaN, NaN, NaN, NaN])
  const earn = earningsFeatures(s.date, s.earningsReactDates)
  const base = baseStaticFeatures(s)
  const stat = f32(base.map((b, i) => [...b, ...mrows[i], ...earn[i]]))

  const lastIdx: number[] = []
  for (let i = 0; i < n; i++) lastIdx[grp[i]] = i
  const rowOk = (r: number[]) => r.every((x) => !Number.isNaN(x))
  const dOk = daily.map(rowOk)
  const wOk = weekly.map(rowOk)
  const weeklyIndex: number[][] = []
  const valid: boolean[] = []
  let run = 0
  for (let i = 0; i < n; i++) {
    run = dOk[i] ? run + 1 : 0
    const wi: number[] = []
    for (let j = weeklyWindow - 1; j >= 1; j--) {
      const g = grp[i] - j
      wi.push(g >= 0 ? lastIdx[g] : -1)
    }
    wi.push(i)
    weeklyIndex.push(wi)
    valid.push(run >= dailyWindow && wi.every((x) => x >= 0 && wOk[x]))
  }
  return { indicators: ind, daily, weekly, static: stat, weeklyIndex, valid }
}

// ── 정규화와 모델 입력 ───────────────────────────────────────────────
export interface NormStats {
  daily: { names: string[]; mean: number[]; std: number[] }
  weekly: { names: string[]; mean: number[]; std: number[] }
  static: { names: string[]; mean: number[]; std: number[] }
  version: string
  daily_window: number
  weekly_window: number
  classes: number[]
}

/** numpy float32 (x − m) / s 와 같게. NaN·inf 는 0. */
function z(x: number, m: number, s: number): number {
  if (!Number.isFinite(x)) return 0
  const y = Math.fround(Math.fround(x - m) / s)
  return Number.isFinite(y) ? y : 0
}

export interface ModelInput {
  daily: Float32Array   // [Ld * 12]
  weekly: Float32Array  // [Lw * 4]
  static: Float32Array  // [16]
}

export function modelInput(f: FeatureRows, t: number, norm: NormStats): ModelInput {
  const Ld = norm.daily_window
  const nd = norm.daily.mean.length
  const nw = norm.weekly.mean.length
  const ns = norm.static.mean.length
  const daily = new Float32Array(Ld * nd)
  for (let k = 0; k < Ld; k++) {
    const row = f.daily[t - Ld + 1 + k]
    for (let j = 0; j < nd; j++) daily[k * nd + j] = z(row[j], norm.daily.mean[j], norm.daily.std[j])
  }
  const wi = f.weeklyIndex[t]
  const weekly = new Float32Array(wi.length * nw)
  wi.forEach((r, k) => {
    for (let j = 0; j < nw; j++) weekly[k * nw + j] = z(f.weekly[r][j], norm.weekly.mean[j], norm.weekly.std[j])
  })
  const st = new Float32Array(ns)
  for (let j = 0; j < ns; j++) st[j] = z(f.static[t][j], norm.static.mean[j], norm.static.std[j])
  return { daily, weekly, static: st }
}
