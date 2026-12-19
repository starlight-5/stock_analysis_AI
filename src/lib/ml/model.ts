/**
 * ONNX 타점 분류 모델 실행 (서버 전용). 파일은 ml/artifacts/ 의 model_{ver}.onnx · norm_{ver}.json.
 * 출력은 (−1 손절 먼저, 0 시간 초과, +1 목표가 먼저) 확률 — 라벨 뜻은 ml/SPEC.md.
 *
 * onnxruntime-web(WebAssembly)을 Node 에서 단일 스레드로 쓴다 (네이티브 onnxruntime-node 보다 함수 용량이 작다).
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { InferenceSession } from 'onnxruntime-web'
import type { ModelInput, NormStats } from './features'

/** 서빙 모델 버전 (ml/SPEC.md '서빙 모델 결정'). 바꿀 때는 ml/artifacts 에 같은 버전 파일 3개가 있어야 한다. */
export const MODEL_VERSION = 'v1_m2'

export function artifactsDir(): string {
  return path.join(process.cwd(), 'ml', 'artifacts')
}

let cache: { version: string; session: InferenceSession; norm: NormStats } | null = null

export async function loadModel(version = MODEL_VERSION, dir = artifactsDir()) {
  if (cache && cache.version === version) return cache
  const ort = await import('onnxruntime-web')
  ort.env.wasm.numThreads = 1
  const [bytes, normText] = await Promise.all([
    readFile(path.join(dir, `model_${version}.onnx`)),
    readFile(path.join(dir, `norm_${version}.json`), 'utf-8'),
  ])
  const session = await ort.InferenceSession.create(new Uint8Array(bytes))
  const norm = JSON.parse(normText) as NormStats
  if (norm.version !== version) throw new Error(`norm 버전(${norm.version})이 모델(${version})과 다릅니다`)
  cache = { version, session, norm }
  return cache
}

export interface Probs {
  down: number   // −1: 손절가에 먼저 닿음
  flat: number   // 0: 10일 동안 둘 다 안 닿음
  up: number     // +1: 목표가에 먼저 닿음
}

/** 여러 종목·날짜를 한 번에 예측한다. */
export async function predict(inputs: ModelInput[], version = MODEL_VERSION): Promise<Probs[]> {
  if (!inputs.length) return []
  const { session, norm } = await loadModel(version)
  const ort = await import('onnxruntime-web')
  const B = inputs.length
  const Ld = norm.daily_window
  const Lw = norm.weekly_window
  const nd = norm.daily.mean.length
  const nw = norm.weekly.mean.length
  const ns = norm.static.mean.length
  const cat = (key: keyof ModelInput, size: number) => {
    const out = new Float32Array(B * size)
    inputs.forEach((x, i) => out.set(x[key], i * size))
    return out
  }
  const res = await session.run({
    daily: new ort.Tensor('float32', cat('daily', Ld * nd), [B, Ld, nd]),
    weekly: new ort.Tensor('float32', cat('weekly', Lw * nw), [B, Lw, nw]),
    static: new ort.Tensor('float32', cat('static', ns), [B, ns]),
  })
  const p = res.probs.data as Float32Array
  return Array.from({ length: B }, (_, i) => ({ down: p[i * 3], flat: p[i * 3 + 1], up: p[i * 3 + 2] }))
}
