/**
 * 서빙용 기술 지표 — ml/stockml/indicators.py 를 한 줄씩 옮긴 것 (공식: ml/SPEC.md).
 * 화면용 src/lib/indicators.ts 와는 다르다(반올림·RSI 경계 처리). 이 파일을 바꾸면 일치 테스트가 깨진다.
 * 값이 없는 앞부분은 NaN.
 */

export function trueRange(h: number[], l: number[], c: number[]): number[] {
  const n = c.length
  const tr = new Array<number>(n).fill(NaN)
  for (let i = 1; i < n; i++) {
    tr[i] = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))
  }
  return tr
}

function rsiValue(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100
  const rs = avgGain / avgLoss
  return 100 - 100 / (1 + rs)
}

export function rsi(c: number[], period = 14): number[] {
  const n = c.length
  const out = new Array<number>(n).fill(NaN)
  if (n <= period) return out
  let gainSum = 0
  let lossSum = 0
  for (let i = 1; i <= period; i++) {
    const d = c[i] - c[i - 1]
    if (d > 0) gainSum += d
    else if (d < 0) lossSum += -d
  }
  let avgGain = gainSum / period
  let avgLoss = lossSum / period
  out[period] = rsiValue(avgGain, avgLoss)
  for (let i = period + 1; i < n; i++) {
    const d = c[i] - c[i - 1]
    const gain = d > 0 ? d : 0
    const loss = d < 0 ? -d : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    out[i] = rsiValue(avgGain, avgLoss)
  }
  return out
}

function sum(a: number[], from: number, to: number): number {
  let s = 0
  for (let i = from; i < to; i++) s += a[i]
  return s
}

export function atr(h: number[], l: number[], c: number[], period = 14): number[] {
  const tr = trueRange(h, l, c)
  const n = tr.length
  const out = new Array<number>(n).fill(NaN)
  if (n <= period) return out
  let a = sum(tr, 1, period + 1) / period
  out[period] = a
  for (let i = period + 1; i < n; i++) {
    a = (a * (period - 1) + tr[i]) / period
    out[i] = a
  }
  return out
}

export function adx(h: number[], l: number[], c: number[], period = 14) {
  const n = c.length
  const plusDi = new Array<number>(n).fill(NaN)
  const minusDi = new Array<number>(n).fill(NaN)
  const adxOut = new Array<number>(n).fill(NaN)
  if (n < 2 * period) return { adx: adxOut, plusDi, minusDi }

  const tr = trueRange(h, l, c)
  const pdm = new Array<number>(n).fill(0)
  const mdm = new Array<number>(n).fill(0)
  for (let i = 1; i < n; i++) {
    const up = h[i] - h[i - 1]
    const down = l[i - 1] - l[i]
    pdm[i] = up > down && up > 0 ? up : 0
    mdm[i] = down > up && down > 0 ? down : 0
  }
  let sTr = sum(tr, 1, period + 1)
  let sP = sum(pdm, 1, period + 1)
  let sM = sum(mdm, 1, period + 1)
  const dx = new Array<number>(n).fill(NaN)
  for (let i = period; i < n; i++) {
    if (i > period) {
      sTr = sTr - sTr / period + tr[i]
      sP = sP - sP / period + pdm[i]
      sM = sM - sM / period + mdm[i]
    }
    const p = sTr === 0 ? 0 : (100 * sP) / sTr
    const m = sTr === 0 ? 0 : (100 * sM) / sTr
    plusDi[i] = p
    minusDi[i] = m
    const tot = p + m
    dx[i] = tot === 0 ? 0 : (100 * Math.abs(p - m)) / tot
  }
  const first = 2 * period - 1
  let a = sum(dx, period, first + 1) / period
  adxOut[first] = a
  for (let i = first + 1; i < n; i++) {
    a = (a * (period - 1) + dx[i]) / period
    adxOut[i] = a
  }
  return { adx: adxOut, plusDi, minusDi }
}

export function obv(c: number[], v: number[]): number[] {
  const n = c.length
  const out = new Array<number>(n).fill(0)
  for (let i = 1; i < n; i++) {
    if (c[i] > c[i - 1]) out[i] = out[i - 1] + v[i]
    else if (c[i] < c[i - 1]) out[i] = out[i - 1] - v[i]
    else out[i] = out[i - 1]
  }
  return out
}

export interface Indicators {
  rsi: number[]
  atr: number[]
  adx: number[]
  plusDi: number[]
  minusDi: number[]
  obv: number[]
}

export function computeIndicators(h: number[], l: number[], c: number[], v: number[], period = 14): Indicators {
  const a = adx(h, l, c, period)
  return { rsi: rsi(c, period), atr: atr(h, l, c, period), adx: a.adx, plusDi: a.plusDi, minusDi: a.minusDi, obv: obv(c, v) }
}
