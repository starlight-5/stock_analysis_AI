/**
 * 환각률: 분석가·사회자 글에 나온 숫자 중 공통 자료에 없는 숫자의 비율.
 *
 * - 날짜(YYYY-MM-DD)는 자료에 있는 날짜와 정확히 같아야 한다.
 * - 그 밖의 숫자는 자료 본문(라벨 포함)에 나온 숫자와 같거나, 그 숫자를 소수 한 자리 덜 적어 반올림한 값이어야 한다
 *   (45.4 → 45 는 근거 있음, 2.96 → 3 은 두 자리를 줄였으므로 근거 없음: 다른 계산 결과가 우연히 맞는 것을 막는다).
 *   부호는 보지 않는다 ("−3.2%" 와 "3.2% 하락"은 같은 근거).
 * - 글의 숫자 뒤에 단위(%, %p, 배, 달러, 조 달러, 억 달러, 거래일, 일)가 붙어 있으면 자료 숫자의 단위와 같아야 한다
 *   ("3배"는 자료의 "-3.3%"로 뒷받침되지 않는다). 단위를 생략한 숫자는 단위를 따지지 않고, '거래일'과 '일'은 같은 단위로 본다.
 * - 단위 변환·재계산한 숫자(예: 십억 달러 → 조 달러, 두 값의 차이)는 자료에 없으므로 환각으로 센다.
 */
export interface NumberToken {
  raw: string
  value: number
  decimals: number
  /** 숫자 바로 뒤의 단위 ('' = 없음) */
  unit: string
  isDate: boolean
}

const DATE_RE = /\d{4}-\d{2}-\d{2}/g
const NUM_RE = /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%p|%|배|조 달러|억 달러|달러|거래일|일)?/g

/** '거래일'과 '일'은 같은 단위로 본다 */
function normUnit(u: string | undefined): string {
  if (u === '거래일') return '일'
  return u ?? ''
}

export function extractNumbers(text: string): NumberToken[] {
  const out: NumberToken[] = []
  const rest = text.replace(DATE_RE, (d) => {
    out.push({ raw: d, value: Number.NaN, decimals: 0, unit: '', isDate: true })
    return ' '
  })
  for (const m of rest.matchAll(NUM_RE)) {
    const raw = m[0].trim()
    const clean = m[1].replace(/,/g, '')
    const dot = clean.indexOf('.')
    out.push({ raw, value: Number(clean), decimals: dot < 0 ? 0 : clean.length - dot - 1, unit: normUnit(m[2]), isDate: false })
  }
  return out
}

export interface Allowed {
  dates: Set<string>
  values: { value: number; decimals: number; unit: string }[]
}

export function allowedFrom(sourceText: string): Allowed {
  const dates = new Set<string>()
  const values: Allowed['values'] = []
  for (const tok of extractNumbers(sourceText)) {
    if (tok.isDate) dates.add(tok.raw)
    else values.push({ value: tok.value, decimals: tok.decimals, unit: tok.unit })
  }
  return { dates, values }
}

export function isSupported(tok: NumberToken, allowed: Allowed): boolean {
  if (tok.isDate) return allowed.dates.has(tok.raw)
  const f = 10 ** tok.decimals
  return allowed.values.some((v) => (tok.unit === '' || tok.unit === v.unit) && v.decimals - tok.decimals <= 1 && Math.abs(Math.round(Math.abs(v.value) * f) / f - tok.value) < 1e-9)
}

export interface HallucinationReport {
  total: number
  unsupported: number
  /** unsupported ÷ total (숫자가 하나도 없으면 0) */
  rate: number
  examples: { where: string; raw: string }[]
}

/** texts: [어디서 나온 글인지, 글] */
export function measure(texts: [string, string][], allowed: Allowed): HallucinationReport {
  let total = 0
  const examples: { where: string; raw: string }[] = []
  for (const [where, text] of texts) {
    for (const tok of extractNumbers(text)) {
      total++
      if (!isSupported(tok, allowed)) examples.push({ where, raw: tok.raw })
    }
  }
  return { total, unsupported: examples.length, rate: total ? examples.length / total : 0, examples }
}
