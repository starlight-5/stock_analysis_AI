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
  return NextResponse.json({ run, predictions, candidates, summaries, opinions, outcomes })
}
