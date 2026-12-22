/**
 * 관리자 전용: 실적·지표 캘린더.
 *   GET ?          → { today, events, alerts }
 *   GET ?alerts=1  → { alerts } (메뉴 배지·관리 화면용)
 */
import { NextResponse, type NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { requireAdmin } from '@/lib/authz'
import { prisma } from '@/lib/prisma'
import type { MacroContext } from '@/lib/agents/macroEvents'
import { calendarAlerts } from '@/lib/calendar/alerts'
import { earningsEvents, macroEvents, nyToday, sortEvents } from '@/lib/calendar/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const denied = await requireAdmin()
  if (denied) return denied
  const now = new Date()
  const today = nyToday(now)
  const [ctx, last] = await Promise.all([
    prisma.mlMacroContext.findFirst({ orderBy: { date: 'desc' } }),
    prisma.mlEarnings.findFirst({ orderBy: { accepted: 'desc' }, select: { accepted: true } }),
  ])
  const alerts = calendarAlerts({
    today, now, syncedAt: ctx?.updatedAt ?? null, lastFiling: last?.accepted ?? null,
    releases: (ctx?.data as MacroContext | undefined)?.releases,
  })
  if (req.nextUrl.searchParams.get('alerts')) return NextResponse.json({ alerts })

  const session = await getServerSession(authOptions)
  const userId = session!.user.id
  const [filings, watch, positions] = await Promise.all([
    prisma.mlEarnings.findMany(),
    prisma.watchlistItem.findMany({ where: { userId }, select: { ticker: true } }),
    prisma.position.findMany({ where: { userId, status: 'active' }, select: { ticker: true } }),
  ])
  // 관심 종목은 'BRK-B', 실적 표는 'BRK.B' 처럼 적는다
  const mine = new Set([...watch, ...positions].map((x) => x.ticker.replace('-', '.')).map((t) => (t === 'GOOG' ? 'GOOGL' : t)))
  const events = sortEvents([...macroEvents(), ...earningsEvents(filings, today, mine)])
  return NextResponse.json({ today, events, alerts })
}
