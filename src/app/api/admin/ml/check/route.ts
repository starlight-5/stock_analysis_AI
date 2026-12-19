/**
 * 관리자 전용: 배포 환경에서 ONNX 모델이 실제로 도는지 점검한다.
 * 일치 테스트 정답 파일(합성 가격)로 피처 → 예측을 돌려 정답 확률과의 최대 차이·소요 시간을 돌려준다.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/authz'
import { buildFeatures, modelInput } from '@/lib/ml/features'
import { MODEL_VERSION, artifactsDir, loadModel, predict } from '@/lib/ml/model'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Num = number | null
const num = (a: Num[]) => a.map((x) => (x === null ? NaN : x))

export async function GET() {
  const denied = await requireAdmin()
  if (denied) return denied

  const t0 = Date.now()
  const { norm } = await loadModel()
  const loadMs = Date.now() - t0
  const golden = JSON.parse(await readFile(path.join(artifactsDir(), `golden_${MODEL_VERSION}.json`), 'utf-8'))
  const market = { date: golden.market.date, close: num(golden.market.adj_close), vix: num(golden.market.vix) }

  const t1 = Date.now()
  let maxDiff = 0
  const cases = []
  for (const c of golden.cases) {
    const x = c.input
    const f = buildFeatures({
      date: x.date, open: num(x.adj_open), high: num(x.adj_high), low: num(x.adj_low), close: num(x.adj_close),
      volume: num(x.adj_volume), vix: num(x.vix), us10y: num(x.us10y), per: num(x.per), roe: num(x.roe), ps: num(x.ps),
      isEtf: x.is_etf, earningsReactDates: x.earnings_react_dates,
    }, market, norm.daily_window, norm.weekly_window)
    const probs = await predict(c.expected.predict_index.map((t: number) => modelInput(f, t, norm)))
    probs.forEach((p, k) => {
      const e = c.expected.probs[k] as number[]
      maxDiff = Math.max(maxDiff, Math.abs(p.down - e[0]), Math.abs(p.flat - e[1]), Math.abs(p.up - e[2]))
    })
    const last = probs[probs.length - 1]
    cases.push({ name: c.name, last: { down: +last.down.toFixed(4), flat: +last.flat.toFixed(4), up: +last.up.toFixed(4) } })
  }
  const ok = maxDiff <= golden.tolerance.probs
  return NextResponse.json({
    ok,
    version: MODEL_VERSION,
    maxProbDiff: maxDiff,
    loadMs,
    predictMs: Date.now() - t1,
    rssMB: Math.round(process.memoryUsage().rss / 1e6),
    cases,
  }, { status: ok ? 200 : 500 })
}
