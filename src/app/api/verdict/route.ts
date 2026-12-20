/**
 * 관리자 전용: 종목의 최근 진입 판단 (일일 파이프라인이 매긴 것).
 *   GET ?ticker=AAPL → { date, verdict, reasons, pUp } | 404 (대상 113종목이 아니거나 아직 판단 없음)
 */
import { NextResponse, type NextRequest } from 'next/server'
import { requireAdmin } from '@/lib/authz'
import { prisma } from '@/lib/prisma'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const denied = await requireAdmin()
  if (denied) return denied
  const ticker = (req.nextUrl.searchParams.get('ticker') ?? '').toUpperCase()
  if (!/^[A-Z.]{1,6}$/.test(ticker)) return NextResponse.json({ error: '종목 형식' }, { status: 400 })
  const p = await prisma.mlPrediction.findFirst({
    where: { ticker, verdict: { not: null } },
    orderBy: { date: 'desc' },
    select: { date: true, verdict: true, verdictReasons: true, pUp: true },
  })
  if (!p) return NextResponse.json({ error: '판단 없음' }, { status: 404 })
  return NextResponse.json({ date: p.date, verdict: p.verdict, reasons: p.verdictReasons ?? [], pUp: p.pUp })
}
