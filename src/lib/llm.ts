/**
 * LLM 호출 공통 모듈
 *
 * 모든 LLM 호출은 여기를 거친다. 모델은 '역할(role)'로 고르고, 실제 모델 이름은 환경 변수로 바꾼다.
 * 공급자(provider)를 추가할 때는 PROVIDERS 에 구현을 넣고 모델 이름을 "provider:model" 로 지정한다.
 *
 *   역할        환경 변수              기본값
 *   default     LLM_MODEL_DEFAULT      gemini:gemini-3.1-flash-lite   (기존 전략 분석·종목 선정·섹터)
 *   analyst     LLM_MODEL_ANALYST      LLM_MODEL_DEFAULT              (토론 분석가 4명)
 *   moderator   LLM_MODEL_MODERATOR    LLM_MODEL_DEFAULT              (토론 사회자)
 *
 * 토론 모델 결정 (2026-12-20): 무료 키로 분석가·사회자 모두 gemini-3.1-flash-lite.
 * 기획서는 분석가 Flash·사회자 Pro 였으나 무료 등급에서 Pro 는 할당량이 없고 3.8-flash 는 하루 20회라 매일 토론이 안 된다.
 * 결제를 등록하면 위 환경 변수만 바꾸면 된다 (docs/ml-agents.md).
 *
 * 공급자 접두어가 없으면 gemini 로 본다. API 키는 URL 이 아니라 헤더로 보낸다 (로그에 키가 남지 않게).
 */

export type LlmRole = 'default' | 'analyst' | 'moderator'

export interface GenerateOptions {
  prompt: string
  role?: LlmRole
  /** 역할 대신 모델을 직접 지정 ("gemini:모델명" 또는 "모델명") */
  model?: string
  temperature?: number
  maxOutputTokens?: number
  timeoutMs?: number
  /** true 면 JSON 으로만 답하게 요청한다 */
  json?: boolean
  /** 0 이면 일시적 오류에도 다시 시도하지 않는다 (기본: 2번 더 시도) */
  retries?: 0
}

export interface GenerateResult {
  text: string
  /** 실제로 쓴 모델 ("gemini:gemini-3.1-flash-lite") — 기록용 */
  model: string
}

interface ProviderRequest extends Required<Omit<GenerateOptions, 'role' | 'model' | 'retries'>> {
  modelName: string
}

type Provider = (req: ProviderRequest) => Promise<string>

const DEFAULT_MODEL = 'gemini:gemini-3.1-flash-lite'

export class LlmError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'LlmError'
  }
}

// ─── 공급자 구현 ─────────────────────────────────────────────────

const gemini: Provider = async (req) => {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new LlmError('GEMINI_API_KEY가 설정되지 않았습니다.')

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.modelName)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: req.prompt }] }],
        generationConfig: {
          ...(req.json ? { responseMimeType: 'application/json' } : {}),
          temperature: req.temperature,
          maxOutputTokens: req.maxOutputTokens,
        },
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
    },
  )
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 500)
    throw new LlmError(`Gemini HTTP ${res.status}${body ? `: ${body}` : ''}`, res.status)
  }
  const json = await res.json()
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text
  if (!text) throw new LlmError('Gemini 응답 없음')
  return text
}

const PROVIDERS: Record<string, Provider> = { gemini }

// ─── 공개 함수 ───────────────────────────────────────────────────

export function modelForRole(role: LlmRole = 'default'): string {
  const base = process.env.LLM_MODEL_DEFAULT || DEFAULT_MODEL
  if (role === 'analyst') return process.env.LLM_MODEL_ANALYST || base
  if (role === 'moderator') return process.env.LLM_MODEL_MODERATOR || base
  return base
}

function parseModel(spec: string): { provider: string; modelName: string } {
  const i = spec.indexOf(':')
  return i > 0
    ? { provider: spec.slice(0, i), modelName: spec.slice(i + 1) }
    : { provider: 'gemini', modelName: spec }
}

export function isLlmConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY
}

export async function generateText(opts: GenerateOptions): Promise<GenerateResult> {
  const spec = opts.model ?? modelForRole(opts.role)
  const { provider, modelName } = parseModel(spec)
  const call = PROVIDERS[provider]
  if (!call) throw new LlmError(`지원하지 않는 LLM 공급자: ${provider}`)
  const req = {
    prompt: opts.prompt,
    modelName,
    temperature: opts.temperature ?? 0,
    maxOutputTokens: opts.maxOutputTokens ?? 2048,
    timeoutMs: opts.timeoutMs ?? 30_000,
    json: opts.json ?? false,
  }
  // 일시적인 오류(분당 한도 429, 과부하 500·503)는 잠시 뒤 다시 시도한다
  const waits = opts.retries === 0 ? [] : [5_000, 20_000]
  for (let attempt = 0; ; attempt++) {
    try {
      return { text: await call(req), model: `${provider}:${modelName}` }
    } catch (e) {
      const retryable = e instanceof LlmError && [429, 500, 503].includes(e.status ?? 0)
      if (!retryable || attempt >= waits.length) throw e
      await new Promise((r) => setTimeout(r, waits[attempt]))
    }
  }
}

/** 응답 앞뒤의 ```json 펜스를 걷어 내고 JSON 으로 읽는다 */
export function parseJsonText<T = unknown>(raw: string): T {
  return JSON.parse(raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim()) as T
}

export async function generateJson<T = unknown>(opts: Omit<GenerateOptions, 'json'>): Promise<{ data: T; model: string; text: string }> {
  const r = await generateText({ ...opts, json: true })
  return { data: parseJsonText<T>(r.text), model: r.model, text: r.text }
}
