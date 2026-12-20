/**
 * 관리자 전용: 일일 파이프라인 기록 조회.
 *   GET ?           → 최근 실행 30일 + 성적표
 *   GET ?date=YYYY-MM-DD → 그날 실행 상태·예측 상위·후보·토론 전문
 */
import { NextResponse, type NextRequest } from 'next/server'
import { requireAdmin } from '@/lib/authz'
import { prisma } from '@/lib/prisma'
import { loadScoreRows } from '@/lib/pipeline/run'
import { scorecard } from '@/lib/pipeline/scorecard'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const denied = await requireAdmin()
  if (denied) return denied
  const date = req.nextUrl.searchParams.get('date')
  if (!date) {
    const runs = await prisma.mlDailyRun.findMany({
      orderBy: { date: 'desc' }, take: 30,
      select: { date: true, status: true, step: true, startedAt: true, finishedAt: true, mailSentAt: true },
    })
    const rows = await loadScoreRows()
    return NextResponse.json({ runs, scorecard: scorecard(rows), resolved: rows.length })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: '날짜 형식' }, { status: 400 })
  const [run, predictions, candidates, summaries, opinions, outcomes] = await Promise.all([
    prisma.mlDailyRun.findUnique({ where: { date } }),
    prisma.mlPrediction.findMany({ where: { date }, orderBy: { pUp: 'desc' } }),
    prisma.mlCandidate.findMany({ where: { date }, orderBy: [{ source: 'asc' }, { rank: 'asc' }] }),
    prisma.mlDebateSummary.findMany({ where: { date } }),
    prisma.mlAgentOpinion.findMany({ where: { date }, orderBy: [{ ticker: 'asc' }, { round: 'asc' }, { analyst: 'asc' }] }),
    prisma.mlOutcome.findMany({ where: { date } }),
  ])
  // 화면용 시세: SPY 60일 캔들(배경) + 후보·상위 15·지금 진입 종목의 30거래일 종가(스파크라인)
  const top = predictions.filter((p) => !p.hold).slice(0, 15).map((p) => p.ticker)
  const enters = predictions.filter((p) => p.verdict === 'enter').map((p) => p.ticker)
  const tickers = [...new Set(['SPY', ...candidates.map((c) => c.ticker), ...top, ...enters])]
  const from = new Date(Date.parse(`${date}T00:00:00Z`) - 100 * 86400000).toISOString().slice(0, 10)
  const rows = await prisma.mlPrice.findMany({
    where: { ticker: { in: tickers }, date: { gte: from, lte: date } },
    select: { ticker: true, date: true, open: true, high: true, low: true, close: true },
    orderBy: [{ ticker: 'asc' }, { date: 'asc' }],
  })
  const spark: Record<string, number[]> = {}
  for (const r of rows) (spark[r.ticker] ??= []).push(r.close)
  for (const t of Object.keys(spark)) spark[t] = spark[t].slice(-30)
  const spy = rows.filter((r) => r.ticker === 'SPY').slice(-60).map(({ date: d, open, high, low, close }) => ({ d, o: open, h: high, l: low, c: close }))
  return NextResponse.json({ run, predictions, candidates, summaries, opinions, outcomes, spark, spy })
}
