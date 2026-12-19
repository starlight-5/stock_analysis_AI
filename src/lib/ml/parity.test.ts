/**
 * 학습-서빙 일치 테스트: Python(ml/stockml)이 합성 가격으로 만든 정답 파일과 TypeScript 결과를 비교한다.
 * 지표·피처는 소수 6자리(1e-6), 확률은 4자리(1e-4). 실패하면 빌드가 멈춘다 (package.json build).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DAILY, STATIC, WEEKLY, buildFeatures, modelInput, type MarketInput, type NormStats, type SeriesInput } from './features'
import { MODEL_VERSION, artifactsDir, predict } from './model'

type Num = number | null
interface GoldenCase {
  name: string
  input: Record<string, Num[]> & { date: string[]; is_etf: boolean; earnings_react_dates: string[] }
  expected: {
    indicators: Record<string, Num[]>
    daily_features: Record<string, Num[]>
    weekly_features: Record<string, Num[]>
    static_features: Record<string, Num[]>
    first_valid_index: number
    predict_index: number[]
    weekly_window_index: number[][]
    normalized_last: { daily: Num[]; weekly: Num[]; static: Num[] }
    probs: Num[][]
  }
}
interface Golden {
  version: string
  tolerance: { features: number; probs: number }
  market: Record<string, Num[]> & { date: string[] }
  cases: GoldenCase[]
}

const dir = artifactsDir()
const golden = JSON.parse(readFileSync(path.join(dir, `golden_${MODEL_VERSION}.json`), 'utf-8')) as Golden
const norm = JSON.parse(readFileSync(path.join(dir, `norm_${MODEL_VERSION}.json`), 'utf-8')) as NormStats
const num = (a: Num[]) => a.map((x) => (x === null ? NaN : x))
const TOL = golden.tolerance.features

function expectClose(actual: number[], expected: Num[], tol: number, label: string) {
  expect(actual.length, `${label} 길이`).toBe(expected.length)
  for (let i = 0; i < expected.length; i++) {
    const e = expected[i]
    const a = actual[i]
    if (e === null) {
      if (!Number.isNaN(a)) throw new Error(`${label}[${i}]: 기대 NaN, 실제 ${a}`)
      continue
    }
    if (!(Math.abs(a - e) <= tol)) throw new Error(`${label}[${i}]: 기대 ${e}, 실제 ${a} (차이 ${Math.abs(a - e)})`)
  }
}

const market: MarketInput = { date: golden.market.date, close: num(golden.market.adj_close), vix: num(golden.market.vix) }

function seriesOf(c: GoldenCase): SeriesInput {
  const x = c.input
  return {
    date: x.date, open: num(x.adj_open), high: num(x.adj_high), low: num(x.adj_low), close: num(x.adj_close),
    volume: num(x.adj_volume), vix: num(x.vix), us10y: num(x.us10y), per: num(x.per), roe: num(x.roe), ps: num(x.ps),
    isEtf: x.is_etf, earningsReactDates: x.earnings_react_dates,
  }
}

describe(`학습-서빙 일치 (${golden.version})`, () => {
  it('정답 파일·정규화 파일 버전이 서빙 모델과 같다', () => {
    expect(golden.version).toBe(MODEL_VERSION)
    expect(norm.version).toBe(MODEL_VERSION)
    expect(norm.static.names).toEqual([...STATIC])
    expect(norm.daily.names).toEqual([...DAILY])
    expect(norm.weekly.names).toEqual([...WEEKLY])
  })

  for (const c of golden.cases) {
    describe(c.name, () => {
      const f = buildFeatures(seriesOf(c), market, norm.daily_window, norm.weekly_window)

      it('지표 (RSI·ATR·ADX·DI·OBV)', () => {
        const ind = f.indicators
        const map: Record<string, number[]> = { rsi: ind.rsi, atr: ind.atr, adx: ind.adx, plus_di: ind.plusDi, minus_di: ind.minusDi, obv: ind.obv }
        for (const [k, v] of Object.entries(map)) expectClose(v, c.expected.indicators[k], TOL, k)
      })

      it('일봉·주봉·정적 피처', () => {
        DAILY.forEach((n, j) => expectClose(f.daily.map((r) => r[j]), c.expected.daily_features[n], TOL, n))
        WEEKLY.forEach((n, j) => expectClose(f.weekly.map((r) => r[j]), c.expected.weekly_features[n], TOL, n))
        STATIC.forEach((n, j) => expectClose(f.static.map((r) => r[j]), c.expected.static_features[n], TOL, n))
      })

      it('예측 가능한 날과 주봉 창', () => {
        expect(f.valid.indexOf(true)).toBe(c.expected.first_valid_index)
        c.expected.predict_index.forEach((t, k) => {
          expect(f.valid[t]).toBe(true)
          expect(f.weeklyIndex[t]).toEqual(c.expected.weekly_window_index[k])
        })
        const validIdx = f.valid.flatMap((v, i) => (v ? [i] : []))
        expect(validIdx.slice(-c.expected.predict_index.length)).toEqual(c.expected.predict_index)
      })

      it('정규화한 모델 입력 (마지막 날)', () => {
        const t = c.expected.predict_index[c.expected.predict_index.length - 1]
        const x = modelInput(f, t, norm)
        expectClose(Array.from(x.daily), c.expected.normalized_last.daily, TOL, 'daily')
        expectClose(Array.from(x.weekly), c.expected.normalized_last.weekly, TOL, 'weekly')
        expectClose(Array.from(x.static), c.expected.normalized_last.static, TOL, 'static')
      })

      it('ONNX 확률 (소수 4자리)', async () => {
        const probs = await predict(c.expected.predict_index.map((t) => modelInput(f, t, norm)))
        probs.forEach((p, k) => expectClose([p.down, p.flat, p.up], c.expected.probs[k], golden.tolerance.probs, `probs[${k}]`))
      })
    })
  }
})
