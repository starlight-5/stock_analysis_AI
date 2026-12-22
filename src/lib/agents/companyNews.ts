/**
 * 토론 자료의 '회사 전망'과 '최근 뉴스' 절. 모델 입력이 아니라 토론 전용.
 * - 회사 전망: ml_outlook (SEC 8-K 실적 발표문의 전망 부분 원문, GitHub Actions 의 ml-sync 가 매일 채움)
 * - 뉴스: Yahoo Finance 검색의 기사 제목. 본문은 읽지 않으므로 '제목일 뿐'이라고 자료에 적는다.
 * 가져오지 못하면 빈 값을 돌려주고 토론은 계속한다.
 */
export interface Outlook { filed: string; text: string }
export interface Headline { date: string; publisher: string; title: string }

const NEWS_DAYS = 7
const MAX_NEWS = 6
/** 실적 발표는 분기마다 있으므로 이보다 오래된 전망은 낡은 것으로 본다 */
const OUTLOOK_MAX_AGE_DAYS = 120

type Add = (section: string, id: string, label: string, value: string, text: string) => void

interface YahooNews { title?: string; publisher?: string; providerPublishTime?: number; relatedTickers?: string[] }

/** 이 종목 기사만: 여러 종목 묶음 기사, 추천 목록, 시장조사 보고서 광고를 뺀다 */
export function pickHeadlines(raw: YahooNews[], symbol: string, now: Date): Headline[] {
  const since = now.getTime() - NEWS_DAYS * 86_400_000
  const seen = new Set<string>()
  const out: (Headline & { at: number })[] = []
  for (const n of raw) {
    const title = (n.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const at = (n.providerPublishTime ?? 0) * 1000
    const rel = n.relatedTickers ?? []
    if (!title || seen.has(title) || at < since || at > now.getTime()) continue
    if (!rel.includes(symbol) || rel.length > 5) continue
    if (/\b\d+\b.*\bstocks\b|\bstocks to (buy|watch|sell)\b/i.test(title)) continue // '사야 할 주식 3선' 류
    if (/market (size|forecast|report|to (grow|reach))|profiling|\bCAGR\b/i.test(title)) continue
    seen.add(title)
    out.push({ at, date: new Date(at).toISOString().slice(0, 10), publisher: (n.publisher ?? '').slice(0, 40), title })
  }
  out.sort((a, b) => b.at - a.at)
  return out.slice(0, MAX_NEWS).map(({ date, publisher, title }) => ({ date, publisher, title }))
}

export async function fetchHeadlines(ticker: string, now = new Date()): Promise<Headline[]> {
  const symbol = ticker.replace('.', '-')
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(symbol)}&newsCount=20&quotesCount=0&enableFuzzyQuery=false`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(6000) },
    )
    if (!res.ok) return []
    return pickHeadlines((await res.json()).news ?? [], symbol, now)
  } catch {
    return []
  }
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export function companyFacts(add: Add, asOf: string, outlook?: Outlook | null, news?: Headline[]) {
  if (outlook?.text && daysBetween(outlook.filed, asOf) <= OUTLOOK_MAX_AGE_DAYS) {
    const text = `"""${outlook.text}"""`
    add('회사 전망 (SEC 실적 발표문 원문 발췌)', 'outlook', `회사가 ${outlook.filed} 실적 발표에서 밝힌 전망`, text, text)
  }
  news?.forEach((n, i) => {
    const text = `${n.date} ${n.publisher}: "${n.title}"`
    add(`최근 ${NEWS_DAYS}일 뉴스 (기사 제목만, 내용은 확인되지 않음)`, `news${i + 1}`, '기사 제목', text, text)
  })
}
