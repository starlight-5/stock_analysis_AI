/**
 * 113종목 딥러닝 예측 + '판단 보류' + 비교용 ADX 규칙 + 토론 후보 선정.
 */
import { buildFeatures, modelInput, type FeatureRows, type ModelInput, type NormStats } from '@/lib/ml/features'
import { loadModel, predict, MODEL_VERSION } from '@/lib/ml/model'
import { toSeries, type BriefInput } from '@/lib/agents/prepare'
import { seededRandom } from './dates'

/**
 * 판단 보류: 정규화한 입력이 학습 분포에서 크게 벗어나면(|z| > HOLD_Z) 모델 확률을 믿지 않는다.
 * 마지막 날의 일봉 피처와 정적 피처(재무·시장·실적)만 본다 (과거 창의 큰 값은 이미 학습에서 본 종류).
 */
export const HOLD_Z = 6

export interface Prediction {
  ticker: string
  date: string
  modelVersion: string
  pUp: number; pFlat: number; pDown: number
  hold: boolean; holdReason: string | null
  adxRule: boolean
  close: number; atr: number
}

function holdCheck(x: ModelInput, norm: NormStats): string | null {
  const nd = norm.daily.mean.length
  const last = x.daily.slice(x.daily.length - nd)
  const out: string[] = []
  last.forEach((v, j) => { if (Math.abs(v) > HOLD_Z) out.push(norm.daily.names[j]) })
  x.static.forEach((v, j) => { if (Math.abs(v) > HOLD_Z) out.push(norm.static.names[j]) })
  return out.length ? `학습 범위 밖 입력: ${out.join(', ')}` : null
}

export async function predictAll(inputs: BriefInput[]): Promise<{ predictions: Prediction[]; skipped: string[] }> {
  const { norm } = await loadModel()
  const rows: { x: BriefInput; f: FeatureRows; t: number; mi: ModelInput }[] = []
  const skipped: string[] = []
  for (const x of inputs) {
    const { series, market } = toSeries(x)
    const f = buildFeatures(series, market, norm.daily_window, norm.weekly_window)
    const t = series.close.length - 1
    if (!f.valid[t]) { skipped.push(x.ticker); continue }
    rows.push({ x, f, t, mi: modelInput(f, t, norm) })
  }
  const probs = await predict(rows.map((r) => r.mi))
  const predictions = rows.map(({ x, f, t, mi }, i) => {
    const reason = holdCheck(mi, norm)
    const ind = f.indicators
    return {
      ticker: x.ticker, date: x.as_of, modelVersion: MODEL_VERSION,
      pUp: probs[i].up, pFlat: probs[i].flat, pDown: probs[i].down,
      hold: reason !== null, holdReason: reason,
      adxRule: ind.adx[t] > 25 && ind.plusDi[t] > ind.minusDi[t],
      close: x.series.close[t] as number, atr: ind.atr[t],
    }
  })
  return { predictions, skipped }
}

export const N_TOP = 4
export const N_RANDOM = 4

/** 딥러닝 상위 4 (보류 제외) + 나머지에서 날짜 시드 무작위 4 */
export function pickCandidates(preds: Prediction[], date: string): { ticker: string; source: 'dl_top' | 'random'; rank: number }[] {
  const ok = preds.filter((p) => !p.hold).sort((a, b) => b.pUp - a.pUp || a.ticker.localeCompare(b.ticker))
  const top = ok.slice(0, N_TOP)
  const rest = ok.slice(N_TOP).sort((a, b) => a.ticker.localeCompare(b.ticker))
  const rnd = seededRandom(date)
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return [
    ...top.map((p, i) => ({ ticker: p.ticker, source: 'dl_top' as const, rank: i + 1 })),
    ...rest.slice(0, N_RANDOM).map((p, i) => ({ ticker: p.ticker, source: 'random' as const, rank: i + 1 })),
  ]
}

/** 발굴(오늘의 추천) 미국 종목 중 토론에 더하는 최대 수. 포워드 테스트 후보(딥러닝 상위·무작위) 다음에 토론한다. */
export const N_DISCOVER = 6

/** 발굴 종목 중 이미 후보가 아닌 것을 상승 확률 순으로 최대 N_DISCOVER 개 */
export function pickDiscover(preds: { ticker: string; pUp: number; hold: boolean }[], discover: string[], taken: string[]) {
  const skip = new Set(taken)
  const want = new Set(discover)
  return preds.filter((p) => want.has(p.ticker) && !p.hold && !skip.has(p.ticker))
    .sort((a, b) => b.pUp - a.pUp || a.ticker.localeCompare(b.ticker))
    .slice(0, N_DISCOVER)
    .map((p, i) => ({ ticker: p.ticker, source: 'discover' as const, rank: i + 1 }))
}
