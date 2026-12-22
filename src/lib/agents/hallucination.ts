/**
 * 환각률: 분석가·사회자 글에 나온 숫자 중 공통 자료에 없는 숫자의 비율.
 *
 * - 날짜(YYYY-MM-DD)는 자료에 있는 날짜와 정확히 같아야 한다.
 * - 그 밖의 숫자는 자료 본문(라벨 포함)에 나온 숫자와 같거나, 그 숫자를 소수 한 자리 덜 적어 반올림한 값이어야 한다
 *   (45.4 → 45 는 근거 있음, 2.96 → 3 은 두 자리를 줄였으므로 근거 없음: 다른 계산 결과가 우연히 맞는 것을 막는다).
 *   부호는 보지 않는다 ("−3.2%" 와 "3.2% 하락"은 같은 근거).
 * - 글의 숫자 뒤에 단위(%, %p, 배, 달러, 조 달러, 억 달러, 거래일, 일)가 붙어 있으면 자료 숫자의 단위와 같아야 한다
 *   ("3배"는 자료의 "-3.3%"로 뒷받침되지 않는다). 단위를 생략한 숫자는 단위를 따지지 않고, '거래일'과 '일'은 같은 단위로 본다.
 * - 영어 원문(회사 전망·뉴스)의 "$9 billion" 을 "90억 달러" 로 옮긴 것은 근거 있음으로 본다.
 * - 그 밖의 단위 변환·재계산한 숫자(예: 십억 달러 → 조 달러, 두 값의 차이)는 자료에 없으므로 환각으로 센다.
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

const EN_MONEY_RE = /\$ ?(\d[\d,]*(?:\.\d+)?)(?: ?(million|billion|trillion)\b)?/gi
const EN_PERCENT_RE = /(?<![\d.])(\d{1,6}(?:\.\d{1,4})?) percent\b/gi
/** 영어 단위 → [한국어 단위, 곱하는 수의 10의 지수] */
const EN_SCALE: Record<string, [string, number]> = { million: ['억 달러', -2], billion: ['억 달러', 1], trillion: ['조 달러', 0] }

/** 회사 전망·뉴스 원문의 "$9 billion", "$0.20", "3 percent" 를 우리말로 옮긴 표기(90억 달러, 0.20달러, 3%)도 근거로 본다 */
function englishValues(text: string): Allowed['values'] {
  const out: Allowed['values'] = []
  // 끝의 0 은 자릿수로 세지 않는다 ($400 million = 4.00억 → 4억)
  const decimals = (x: number) => String(x).split('.')[1]?.length ?? 0
  for (const m of text.matchAll(EN_MONEY_RE)) {
    const num = m[1].replace(/,/g, '')
    const [unit, shift] = m[2] ? EN_SCALE[m[2].toLowerCase()] : ['달러', 0]
    const value = Number((Number(num) * 10 ** shift).toFixed(6))
    out.push({ value, decimals: decimals(value), unit })
  }
  for (const m of text.matchAll(EN_PERCENT_RE)) out.push({ value: Number(m[1]), decimals: decimals(Number(m[1])), unit: '%' })
  return out
}

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** "December 27, 2026" → 2026-12-27 */
function englishDates(text: string): string[] {
  const re = new RegExp(String.raw`\b(${EN_MONTHS.join('|')}) (\d{1,2}), (\d{4})\b`, 'g')
  return [...text.matchAll(re)].map((m) => `${m[3]}-${String(EN_MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`)
}

export function allowedFrom(sourceText: string): Allowed {
  const dates = new Set<string>(englishDates(sourceText))
  const values: Allowed['values'] = englishValues(sourceText)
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
