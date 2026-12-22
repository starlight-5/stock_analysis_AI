/**
 * 5단계 일일 파이프라인. Vercel Cron 이 같은 주소를 여러 번 부르고, 매번 남은 일을 이어서 한다 (daily_run 에 진행 상태).
 *
 *   prices  → Tiingo 일봉 (시간당 45회까지, 113종목이라 3번에 나눠 받음)
 *   predict → 113종목 딥러닝 예측 + 판단 보류 + ADX 규칙, 토론 후보 8개 (딥러닝 상위 4 + 무작위 4) + 발굴 최대 6개
 *   debate  → 후보마다 토론 (flash-lite 분당 15회 → 토론 시작 간격 40초, 한 번 호출에 4~5종목)
 *             딥러닝 상위·무작위 토론이 끝나면 진입 판단을 먼저 내고, 발굴 토론이 끝날 때마다 갱신한다.
 *             마지막 예약 실행(isFinalRun)에서는 토론이 남아도 다음 단계로 넘어간다.
 *   mail    → 진입 판단 확정, 결과 확정(10거래일 경과) 기록 후 아침 메일, 끝
 *
 * 한 번 호출은 함수 제한(300초) 안에서 끝나도록 시간 예산을 본다. 같은 단계를 다시 불러도 결과가 겹치지 않는다.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { buildFactBrief } from '@/lib/agents/factBrief'
import { toSeries } from '@/lib/agents/prepare'
import { runDebate } from '@/lib/agents/debate'
import type { MacroContext } from '@/lib/agents/macroEvents'
import { fetchHeadlines } from '@/lib/agents/companyNews'
import { ALL_TICKERS, isEtf } from './universe'
import { addDays, easternNow, isFinalRun, tradeDate } from './dates'
import { fetchWindow, RateLimited } from './tiingo'
import { assembleInput, type FundRow, type MacroRow, type PriceLike } from './assemble'
import { pickCandidates, pickDiscover, predictAll } from './predict'
import { tripleBarrier } from './outcome'
import { scorecard, techSignals, type ScoreRow, type TechRow } from './scorecard'
import { sendMail, type MailData } from './mail'
import { decideAll, VERDICT_VERSION } from './verdict'

const WINDOW_DAYS = 700          // Tiingo 에서 받는 창 (달력일) — 피처·공통 자료·결과 확인에 충분
const TIINGO_PER_HOUR = 45       // 무료 50회에서 여유
const DEBATE_GAP_MS = 40_000     // 토론 1번 = 호출 9번, 분당 15회 한도
const DEBATE_RESERVE_MS = 75_000 // 토론 하나를 시작하려면 남아 있어야 할 시간
const FINISH_RESERVE_MS = 25_000 // 마지막 실행에서 판단·메일에 남겨 둘 시간
const MAX_DEBATE_FAILS = 2
const SOURCE_ORDER: Record<string, number> = { dl_top: 0, random: 1, discover: 2 }
const bySource = <T extends { source: string; rank: number }>(a: T, b: T) =>
  (SOURCE_ORDER[a.source] ?? 9) - (SOURCE_ORDER[b.source] ?? 9) || a.rank - b.rank

interface Progress {
  tiingoCalls?: string[]
  noData?: string[]
  priceErrors?: Record<string, string>
  skipped?: string[]
  debateFail?: Record<string, number>
  lastDebateAt?: string
  /** 마지막 실행까지 토론하지 못한 종목 */
  debateLeft?: string[]
  mailError?: string
  /** 그날 발굴 추천 미국 종목 — 모델 대상(113종목) 안 / 밖 */
  discover?: string[]
  discoverOut?: string[]
  discoverDate?: string
}

export interface RunResult { date: string; status: string; step: string; log: string[]; elapsedMs: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function runDaily(opts: { now?: Date; budgetMs?: number; date?: string } = {}): Promise<RunResult> {
  const t0 = Date.now()
  const now = opts.now ?? new Date()
  const budget = opts.budgetMs ?? 270_000
  const left = () => budget - (Date.now() - t0)
  const date = opts.date ?? tradeDate(now)
  const log: string[] = []
  const say = (s: string) => log.push(`${new Date().toISOString().slice(11, 19)} ${s}`)

  const run = await prisma.mlDailyRun.upsert({ where: { date }, create: { date }, update: {} })
  let step = run.step
  const progress = (run.progress ?? {}) as Progress
  let flushed = 0 // 이미 DB 에 쓴 로그 줄 수 (여러 번 저장해도 겹치지 않게)
  const save = async (patch: Partial<{ status: string; step: string; finishedAt: Date; mailSentAt: Date }> = {}) => {
    const prev = await prisma.mlDailyRun.findUnique({ where: { date }, select: { log: true } })
    const all = [...((prev?.log as string[]) ?? []), ...log.slice(flushed)].slice(-300)
    const upto = log.length
    await prisma.mlDailyRun.update({
      where: { date },
      data: { step, ...patch, progress: progress as Prisma.InputJsonValue, log: all },
    })
    flushed = upto
  }
  const result = (status: string): RunResult => ({ date, status, step, log, elapsedMs: Date.now() - t0 })

  if (run.status === 'done' || run.status === 'holiday') return result(run.status)

  try {
    if (step === 'prices') {
      const r = await stepPrices(date, now, progress, say, left)
      if (r === 'holiday') { await save({ status: 'holiday', finishedAt: new Date() }); return result('holiday') }
      if (r === 'wait') { await save({ status: 'running' }); return result('running') }
      step = 'predict'
    }
    if (step === 'predict') {
      await stepPredict(date, progress, say)
      step = 'debate'
      await save({ status: 'running' })
    }
    if (step === 'debate') {
      const done = await stepDebate(date, progress, say, left, save, isFinalRun(date, now))
      if (!done) { await save({ status: 'running' }); return result('running') }
      step = 'mail'
    }
    if (step === 'mail') {
      await stepVerdicts(date, say)
      await stepOutcomes(date, say)
      const m = await stepMail(date, progress, say)
      step = 'done'
      await save({ status: 'done', finishedAt: new Date(), ...(m ? { mailSentAt: new Date() } : {}) })
      return result('done')
    }
    await save()
    return result(step)
  } catch (e) {
    say(`오류: ${(e as Error).message.slice(0, 300)}`)
    await save({ status: 'error' }).catch(() => {})
    return result('error')
  }
}

// ── 가격 ─────────────────────────────────────────────────────────────
type FetchOutcome = 'ok' | 'stop' | 'holiday' | 'wait'

/** 한 종목을 받아 DB 에 쓴다. SPY 에 그날이 없으면 기다리거나(아직 미갱신) 휴장으로 끝낸다. */
async function fetchOne(t: string, ctx: {
  date: string; start: string; token: string; late: boolean; p: Progress; noData: Set<string>; say: (s: string) => void
}): Promise<FetchOutcome> {
  const { date, p, noData, say } = ctx
  let rows
  try {
    rows = await fetchWindow(t, ctx.start, ctx.token)
  } catch (err) {
    if (err instanceof RateLimited) { say('Tiingo 한도 초과 응답 — 다음 호출에서'); return 'stop' }
    p.priceErrors = { ...p.priceErrors, [t]: (err as Error).message.slice(0, 200) }
    noData.add(t)
    return 'ok'
  }
  const hasDay = rows.some((r) => r.date === date)
  if (t === 'SPY' && !hasDay) {
    if (ctx.late) { say(`SPY 에 ${date} 가 없음 — 휴장일`); return 'holiday' }
    say(`Tiingo 에 아직 ${date} 종가가 없음 — 다음 호출에서 다시`)
    return 'wait'
  }
  await prisma.$transaction([
    prisma.mlPrice.deleteMany({ where: { ticker: t } }),
    prisma.mlPrice.createMany({ data: rows.filter((r) => r.date <= date) }),
  ])
  if (!hasDay) noData.add(t)
  return 'ok'
}

async function stepPrices(date: string, now: Date, p: Progress, say: (s: string) => void, left: () => number) {
  const token = process.env.TIINGO_API_KEY
  if (!token) throw new Error('TIINGO_API_KEY 없음')
  const latest = await prisma.mlPrice.groupBy({ by: ['ticker'], _max: { date: true } })
  const have = new Map(latest.map((r) => [r.ticker, r._max.date ?? '']))
  const noData = new Set(p.noData ?? [])
  const todo = ALL_TICKERS.filter((t) => (have.get(t) ?? '') < date && !noData.has(t))
  const e = easternNow(now)
  // 동부 20시가 지나도 SPY 에 그날이 없으면 휴장으로 본다
  const ctx = { date, start: addDays(date, -WINDOW_DAYS), token, late: e.date > date || e.hour >= 20, p, noData, say }

  const hourAgo = Date.now() - 3_600_000
  const calls = (p.tiingoCalls ?? []).filter((c) => Date.parse(c) > hourAgo)
  p.tiingoCalls = calls
  for (const [i, t] of todo.entries()) {
    if (calls.length >= TIINGO_PER_HOUR || left() < 20_000) {
      say(`Tiingo 시간당 한도 또는 시간 예산 — 남은 ${todo.length - i}종목은 다음 호출에서`)
      p.noData = [...noData]
      return 'wait'
    }
    calls.push(new Date().toISOString())
    const r = await fetchOne(t, ctx)
    if (r !== 'ok') { p.noData = [...noData]; return r === 'stop' ? 'wait' : r }
  }
  p.noData = [...noData]
  const missing = p.noData.length ? ', 그날 가격 없음: ' + p.noData.join(' ') : ''
  say(`가격 ${todo.length}종목 받음${missing}`)
  return 'ok'
}

// ── DB → 입력 ────────────────────────────────────────────────────────
async function loadInputs(date: string, tickers?: string[]) {
  const from = addDays(date, -WINDOW_DAYS - 30)
  const priceRows = await prisma.mlPrice.findMany({
    where: { date: { gte: from, lte: date }, ...(tickers ? { ticker: { in: [...tickers, 'SPY'] } } : {}) },
    select: { ticker: true, date: true, open: true, high: true, low: true, close: true, volume: true, closeRaw: true, splitFactor: true },
    orderBy: [{ ticker: 'asc' }, { date: 'asc' }],
  })
  const byTicker = new Map<string, PriceLike[]>()
  for (const r of priceRows) {
    if (!byTicker.has(r.ticker)) byTicker.set(r.ticker, [])
    byTicker.get(r.ticker)!.push(r)
  }
  const macro: MacroRow[] = await prisma.mlMacro.findMany({ where: { date: { gte: from, lte: date } } })
  const fund = await prisma.mlFundamental.findMany({ where: { date: { gte: addDays(date, -10), lte: date }, ...(tickers ? { ticker: { in: tickers } } : {}) } })
  const fundBy = new Map<string, FundRow[]>()
  for (const f of fund) {
    if (!fundBy.has(f.ticker)) fundBy.set(f.ticker, [])
    fundBy.get(f.ticker)!.push(f)
  }
  const earn = await prisma.mlEarnings.findMany({ where: { reactDate: { lte: date }, ...(tickers ? { ticker: { in: tickers } } : {}) } })
  const earnBy = new Map<string, string[]>()
  for (const e of earn) {
    if (!earnBy.has(e.ticker)) earnBy.set(e.ticker, [])
    earnBy.get(e.ticker)!.push(e.reactDate)
  }
  const spy = byTicker.get('SPY') ?? []
  return (tickers ?? ALL_TICKERS)
    .filter((t) => byTicker.get(t)?.at(-1)?.date === date)
    .map((t) => assembleInput({
      ticker: t, prices: byTicker.get(t)!, spy, macro,
      fund: isEtf(t) ? [] : fundBy.get(t) ?? [], earnings: earnBy.get(t) ?? [],
    }))
}

// ── 예측·후보 ────────────────────────────────────────────────────────
async function stepPredict(date: string, p: Progress, say: (s: string) => void) {
  const inputs = await loadInputs(date)
  const { predictions, skipped } = await predictAll(inputs)
  p.skipped = skipped
  await prisma.mlPrediction.deleteMany({ where: { date } })
  await prisma.mlPrediction.createMany({ data: predictions })
  const base = pickCandidates(predictions, date)
  const disc = await discoverTickers(date)
  p.discover = disc.inside; p.discoverOut = disc.outside; p.discoverDate = disc.recDate ?? undefined
  const cands = [...base, ...pickDiscover(predictions, disc.inside, base.map((c) => c.ticker))]
  await prisma.mlCandidate.deleteMany({ where: { date } })
  await prisma.mlCandidate.createMany({ data: cands.map((c) => ({ ...c, date })) })
  const holds = predictions.filter((x) => x.hold).map((x) => x.ticker)
  const holdList = holds.length ? ': ' + holds.join(' ') : ''
  say(`예측 ${predictions.length}종목 (창 부족 ${skipped.length}, 판단 보류 ${holds.length}${holdList}) → 후보 ${cands.map((c) => c.ticker).join(' ')}`)
}

// ── 발굴 종목 ────────────────────────────────────────────────────────
/**
 * 예측일 다음 날(KST) 아침까지 만들어진 가장 최근 오늘의 추천에서 미국 종목을 고른다.
 * 추천은 KST 06~08시에 생성되고, 예측 단계는 그 뒤(가격을 다 받은 뒤)에 돈다.
 */
async function discoverTickers(date: string): Promise<{ inside: string[]; outside: string[]; recDate: string | null }> {
  const until = addDays(date, 1)
  const latest = await prisma.dailyRecommendation.findFirst({
    // 추천 생성이 멈춘 날에 오래된 추천을 쓰지 않도록 최근 4일 안에서만
    where: { date: { lte: until, gte: addDays(date, -3) }, market: 'US' }, orderBy: { date: 'desc' }, select: { date: true },
  })
  if (!latest) return { inside: [], outside: [], recDate: null }
  const recs = await prisma.dailyRecommendation.findMany({
    where: { date: latest.date, market: 'US' }, select: { ticker: true }, orderBy: { generatedAt: 'asc' },
  })
  const uni = new Set(ALL_TICKERS)
  const ts = [...new Set(recs.map((r) => r.ticker.toUpperCase().replace('-', '.')))]
  return { inside: ts.filter((t) => uni.has(t)), outside: ts.filter((t) => !uni.has(t)), recDate: latest.date }
}

// ── 토론 ─────────────────────────────────────────────────────────────
async function stepDebate(date: string, p: Progress, say: (s: string) => void, left: () => number, save: () => Promise<void>, final: boolean) {
  const cands = (await prisma.mlCandidate.findMany({ where: { date } })).sort(bySource)
  const done = new Set((await prisma.mlDebateSummary.findMany({ where: { date }, select: { ticker: true } })).map((r) => r.ticker))
  p.debateFail ??= {}
  const todo = cands.filter((c) => !done.has(c.ticker) && (p.debateFail![c.ticker] ?? 0) < MAX_DEBATE_FAILS)
  // 포워드 테스트 후보(딥러닝 상위·무작위)가 다 끝났으면 발굴 토론을 기다리지 않고 판단을 낸다
  const early = async (rest: typeof todo) => {
    if (rest.length && rest.every((c) => c.source === 'discover')) await stepVerdicts(date, say)
  }
  // 두 번 실패한 종목은 메일의 '토론 실패' 에 따로 나온다
  const failedNow = new Set<string>()
  const failedOnce = () => [...failedNow].filter((t) => p.debateFail![t] < MAX_DEBATE_FAILS)
  p.debateLeft = []
  await early(todo)
  for (const [i, c] of todo.entries()) {
    const wait = p.lastDebateAt ? DEBATE_GAP_MS - (Date.now() - Date.parse(p.lastDebateAt)) : 0
    if (left() < DEBATE_RESERVE_MS + Math.max(0, wait)) {
      const rest = todo.slice(i).map((x) => x.ticker)
      if (!final) { say(`토론 ${rest.length}종목 남음 — 다음 호출에서`); return false }
      p.debateLeft = [...failedOnce(), ...rest]
      say(`마지막 실행이라 토론 ${rest.length}종목(${rest.join(' ')})을 남기고 마무리`)
      return true
    }
    if (wait > 0) await sleep(wait)
    p.lastDebateAt = new Date().toISOString()
    try {
      const job = debateOne(date, c.ticker)
      await (final ? withDeadline(job, left() - FINISH_RESERVE_MS) : job)
      say(`토론 ${c.ticker} 완료`)
    } catch (err) {
      p.debateFail[c.ticker] = (p.debateFail[c.ticker] ?? 0) + 1
      failedNow.add(c.ticker)
      say(`토론 ${c.ticker} 실패 (${p.debateFail[c.ticker]}회): ${(err as Error).message.slice(0, 200)}`)
    }
    await early(todo.slice(i + 1))
    await save()
  }
  p.debateLeft = failedOnce()
  return true
}

/** 마지막 실행에서 토론 하나가 응답 없이 남은 시간을 다 쓰지 않게 한다 */
function withDeadline<T>(job: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('남은 시간 안에 끝나지 않음')), ms) })
  return Promise.race([job, limit]).finally(() => clearTimeout(timer))
}

async function debateOne(date: string, ticker: string) {
  const [input] = await loadInputs(date, [ticker])
  if (!input) throw new Error('입력 없음')
  const [pred, macro, outlook, news] = await Promise.all([
    prisma.mlPrediction.findUnique({ where: { date_ticker: { date, ticker } } }),
    // ml-sync(UTC 21시)가 예측일 당일 또는 다음 날 날짜로 쓴다. 일주일보다 오래된 요약은 쓰지 않는다.
    prisma.mlMacroContext.findFirst({ where: { date: { lte: addDays(date, 1), gte: addDays(date, -7) } }, orderBy: { date: 'desc' } }),
    // 참고 자료라 읽지 못해도 토론은 한다
    prisma.mlOutlook.findFirst({ where: { ticker, filed: { lte: date } }, orderBy: { filed: 'desc' } }).catch(() => null),
    isEtf(ticker) ? [] : fetchHeadlines(ticker),
  ])
  const { series, market } = toSeries(input)
  const brief = buildFactBrief({
    ticker, series, market, fundamentals: input.fundamentals,
    prediction: pred ? { up: pred.pUp, flat: pred.pFlat, down: pred.pDown } : null,
    macro: (macro?.data ?? null) as MacroContext | null,
    outlook, news,
  })
  const d = await runDebate(brief)
  const json = (x: unknown) => x as Prisma.InputJsonValue
  await prisma.$transaction([
    prisma.mlFactBrief.upsert({ where: { date_ticker: { date, ticker } }, create: { date, ticker, brief: json(brief) }, update: { brief: json(brief) } }),
    prisma.mlAgentOpinion.deleteMany({ where: { date, ticker } }),
    prisma.mlAgentOpinion.createMany({
      data: d.analysts.flatMap((a) => [
        { date, ticker, analyst: a.persona, round: 1, model: a.models.round1, stance: a.round1.stance, confidence: a.round1.confidence, payload: json(a.round1) },
        { date, ticker, analyst: a.persona, round: 2, model: a.models.round2, stance: a.round2.stance, confidence: a.round2.confidence, payload: json(a.round2) },
      ]),
    }),
    prisma.mlDebateSummary.upsert({
      where: { date_ticker: { date, ticker } },
      create: summaryData(date, ticker, d),
      update: summaryData(date, ticker, d),
    }),
  ])
}

function summaryData(date: string, ticker: string, d: Awaited<ReturnType<typeof runDebate>>) {
  const { model, ...moderator } = d.moderator
  return {
    date, ticker, score: d.score, model,
    moderator: { ...moderator, hallucinationByAgent: d.hallucination.byAgent, examples: d.hallucination.examples, invalidCitations: d.invalidCitations } as Prisma.InputJsonValue,
    hallucinationRate: d.hallucination.rate, numbersTotal: d.hallucination.total, numbersUnsupported: d.hallucination.unsupported,
    invalidCitations: d.invalidCitations.length, calls: d.calls, elapsedMs: d.elapsedMs,
  }
}

// ── 진입 판단 ────────────────────────────────────────────────────────
export async function stepVerdicts(date: string, say: (s: string) => void) {
  const [preds, sums] = await Promise.all([
    prisma.mlPrediction.findMany({ where: { date }, select: { ticker: true, pUp: true, hold: true, holdReason: true, adxRule: true } }),
    prisma.mlDebateSummary.findMany({ where: { date }, select: { ticker: true, score: true } }),
  ])
  const sm = new Map(sums.map((s) => [s.ticker, s.score]))
  const out = decideAll(preds.map((p) => ({ ...p, score: sm.get(p.ticker) ?? null })))
  // 113건을 한 번에 (건별 update 트랜잭션은 풀러 왕복 때문에 5초 제한을 넘긴다)
  const rows = JSON.stringify(out.map((v) => ({ ticker: v.ticker, verdict: v.verdict, reasons: v.reasons })))
  await prisma.$executeRaw`
    UPDATE "dl_prediction" AS d
    SET "verdict" = x.verdict, "verdictReasons" = x.reasons, "verdictVersion" = ${VERDICT_VERSION}
    FROM jsonb_to_recordset(${rows}::jsonb) AS x(ticker text, verdict text, reasons jsonb)
    WHERE d."date" = ${date} AND d."ticker" = x.ticker`
  const enters = out.filter((v) => v.verdict === 'enter').map((v) => v.ticker)
  say(`진입 판단: 지금 진입 ${enters.length}종목${enters.length ? ' (' + enters.join(' ') + ')' : ''}`)
}

// ── 결과 확정 ────────────────────────────────────────────────────────
export async function stepOutcomes(date: string, say: (s: string) => void) {
  const pending = await prisma.mlPrediction.findMany({
    where: { date: { lt: date } },
    select: { date: true, ticker: true, close: true, atr: true },
  })
  const resolved = new Set((await prisma.mlOutcome.findMany({ select: { date: true, ticker: true } })).map((o) => `${o.date}|${o.ticker}`))
  const open = pending.filter((x) => !resolved.has(`${x.date}|${x.ticker}`))
  if (!open.length) return
  const from = open.map((x) => x.date).sort((a, b) => a.localeCompare(b))[0]
  const prices = await prisma.mlPrice.findMany({
    where: { date: { gte: from }, ticker: { in: [...new Set(open.map((x) => x.ticker))] } },
    select: { ticker: true, date: true, open: true, high: true, low: true, close: true },
    orderBy: [{ ticker: 'asc' }, { date: 'asc' }],
  })
  const by = new Map<string, typeof prices>()
  for (const r of prices) {
    if (!by.has(r.ticker)) by.set(r.ticker, [])
    by.get(r.ticker)!.push(r)
  }
  const data = []
  for (const x of open) {
    const bars = by.get(x.ticker) ?? []
    const i = bars.findIndex((b) => b.date === x.date)
    if (i < 0) continue
    // 배당으로 수정주가가 다시 계산됐을 수 있어 ATR 을 같은 비율로 맞춘다
    const atr = x.atr * (bars[i].close / x.close)
    const o = tripleBarrier(bars.slice(i, i + 11), atr)
    if (o) data.push({ date: x.date, ticker: x.ticker, label: o.label, hitDay: o.hitDay, exitReturn: o.exitReturn })
  }
  if (data.length) {
    await prisma.mlOutcome.createMany({ data, skipDuplicates: true })
    say(`결과 확정 ${data.length}건`)
  }
}

export async function loadScoreRows(): Promise<ScoreRow[]> {
  const [outs, preds, cands, sums, runs, recs] = await Promise.all([
    prisma.mlOutcome.findMany(),
    prisma.mlPrediction.findMany({ select: { date: true, ticker: true, adxRule: true, verdict: true } }),
    prisma.mlCandidate.findMany(),
    prisma.mlDebateSummary.findMany({ select: { date: true, ticker: true, score: true } }),
    prisma.mlDailyRun.findMany({ select: { date: true, progress: true } }),
    // snapshot 전체는 커서 기준일만 꺼낸다
    prisma.$queryRaw<TechRow[]>`SELECT "snapshot"->>'asOfDate' AS "asOf", "ticker", "signal"
      FROM "DailyRecommendation" WHERE "market" = 'US' ORDER BY "generatedAt"`,
  ])
  const tech = techSignals(recs)
  const k = (x: { date: string; ticker: string }) => `${x.date}|${x.ticker}`
  const disc = new Set(runs.flatMap((r) => ((r.progress as Progress | null)?.discover ?? []).map((t) => `${r.date}|${t}`)))
  const pm = new Map(preds.map((x) => [k(x), x]))
  const cm = new Map(cands.map((x) => [k(x), x]))
  const sm = new Map(sums.map((x) => [k(x), x]))
  return outs.map((o) => ({
    date: o.date, ticker: o.ticker, label: o.label, exitReturn: o.exitReturn,
    source: cm.get(k(o))?.source ?? null, score: sm.get(k(o))?.score ?? null, adxRule: pm.get(k(o))?.adxRule ?? false,
    verdict: pm.get(k(o))?.verdict ?? null, discover: disc.has(k(o)),
    techSignal: tech.get(k(o)) ?? null,
  }))
}

// ── 메일 ─────────────────────────────────────────────────────────────
export async function buildMail(date: string, notes: string[] = []): Promise<MailData> {
  const [cands, preds, sums] = await Promise.all([
    prisma.mlCandidate.findMany({ where: { date } }).then((x) => x.sort(bySource)),
    prisma.mlPrediction.findMany({ where: { date } }),
    prisma.mlDebateSummary.findMany({ where: { date } }),
  ])
  const pm = new Map(preds.map((x) => [x.ticker, x]))
  const sm = new Map(sums.map((x) => [x.ticker, x]))
  const base = process.env.NEXTAUTH_URL
  return {
    date,
    candidates: cands.map((c) => {
      const s = sm.get(c.ticker)
      return {
        ticker: c.ticker, source: c.source, pUp: pm.get(c.ticker)?.pUp ?? Number.NaN,
        score: s?.score ?? null, summary: (s?.moderator as { summary?: string } | undefined)?.summary ?? null,
        hallucinationRate: s?.hallucinationRate ?? null,
      }
    }),
    holds: preds.filter((x) => x.hold).map((x) => ({ ticker: x.ticker, reason: x.holdReason ?? '' })),
    enters: preds.filter((x) => x.verdict === 'enter').sort((a, b) => b.pUp - a.pUp)
      .map((x) => ({ ticker: x.ticker, reasons: (x.verdictReasons as string[] | null) ?? [] })),
    scorecard: scorecard(await loadScoreRows()),
    notes,
    adminUrl: base ? `${base.replace(/\/$/, '')}/admin/ml?date=${date}` : null,
  }
}

async function stepMail(date: string, p: Progress, say: (s: string) => void): Promise<boolean> {
  const notes: string[] = []
  if (p.noData?.length) notes.push(`그날 가격이 없어 뺀 종목: ${p.noData.join(' ')}`)
  if (p.skipped?.length) notes.push(`데이터 창이 모자라 예측 못 한 종목: ${p.skipped.join(' ')}`)
  const failed = Object.entries(p.debateFail ?? {}).filter(([, n]) => n >= MAX_DEBATE_FAILS).map(([t]) => t)
  if (failed.length) notes.push(`토론 실패: ${failed.join(' ')}`)
  if (p.debateLeft?.length) notes.push(`시간 초과 등으로 토론을 마치지 못한 종목: ${p.debateLeft.join(' ')}`)
  const r = await sendMail(await buildMail(date, notes))
  if (r.sent) say('메일 보냄')
  else { p.mailError = r.reason; say(`메일 못 보냄: ${r.reason}`) }
  return r.sent
}
