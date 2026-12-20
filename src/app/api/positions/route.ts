/**
 * GET/POST/PATCH/DELETE /api/positions
 * 사용자의 활성 포지션을 등록하고, 관리하는 엔드포인트.
 * - GET: 로그인 사용자의 전체 포지션 조회
 * - POST: 신규 포지션 등록 (기존 활성 포지션이 있는 경우 중복 등록 차단 또는 덮어쓰기 유도)
 * - PATCH: 포지션 목표가/손절가 변경 또는 포지션 종료 처리
 * - DELETE: 포지션 강제 삭제
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { Position } from '@/types/stock'
import { fetchFromKoreaInvestment, fetchFromYahooFinance } from '@/lib/dataSource'
import { fillStartDate, minLowFrom } from '@/lib/positionMath'

type DbPosition = NonNullable<Awaited<ReturnType<typeof prisma.position.findFirst>>>

function toPosition(row: DbPosition): Position {
  return {
    id:             row.id,
    ticker:         row.ticker,
    name:           row.name,
    registeredAt:   row.registeredAt.toISOString(),
    signal:         row.signal as Position['signal'],
    summary:        row.summary,
    entryType:      row.entryType as 'lump' | 'split',
    entries:        row.entries as Position['entries'],
    stopLoss:       row.stopLoss,
    stopLossReason: row.stopLossReason,
    targets:        row.targets as Position['targets'],
    risks:          row.risks as Position['risks'],
    holding:        row.holding as unknown as Position['holding'] ?? undefined,
    status:         row.status as 'active' | 'closed',
    closedAt:       row.closedAt?.toISOString(),
  }
}

/**
 * 등록 다음 거래일부터의 일봉 최저가 — 분할 진입 차수가 실제로 닿았는지(체결) 판단용.
 * 조회 실패 시 null (화면은 현재가만으로 판단).
 */
async function barLowSince(ticker: string, registeredAt: Date): Promise<number | null> {
  const isKR = /^\d{6}$/.test(ticker)
  const start = fillStartDate(registeredAt, isKR)
  const days = Math.ceil((Date.now() - registeredAt.getTime()) / 86400000) + 5
  try {
    const bars = isKR ? await fetchFromKoreaInvestment(ticker) : await fetchFromYahooFinance(ticker, days)
    return minLowFrom(bars, start)
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '로그인 필요' }, { status: 401 })

  const rows = await prisma.position.findMany({
    where: { userId: session.user.id, status: 'active' },
    orderBy: { registeredAt: 'desc' },
  })
  const positions = rows.map(toPosition)

  // 하단 메뉴의 개수 표시 등 가벼운 호출은 시세 조회 없이 반환. 포지션 화면만 ?withFills=1
  if (req.nextUrl.searchParams.get('withFills') !== '1') return NextResponse.json(positions)

  const lows = await Promise.all(rows.map((r) => barLowSince(r.ticker, r.registeredAt)))
  return NextResponse.json(positions.map((p, i) => ({ ...p, barLowSinceEntry: lows[i] })))
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '로그인 필요' }, { status: 401 })

  const body = await req.json()
  const { ticker, name, strategy } = body
  if (!ticker || !strategy) return NextResponse.json({ error: '필수 필드 누락' }, { status: 400 })

  const row = await prisma.position.create({
    data: {
      userId:         session.user.id,
      ticker:         ticker.toUpperCase(),
      name:           name ?? ticker.toUpperCase(),
      signal:         strategy.signal,
      summary:        strategy.summary,
      entryType:      strategy.buyStrategy.type,
      entries:        strategy.buyStrategy.entries,
      stopLoss:       strategy.buyStrategy.stopLoss,
      stopLossReason: strategy.buyStrategy.stopLossReason,
      targets:        strategy.sellStrategy.targets,
      risks:          strategy.risks,
      holding:        strategy.holding ?? null,
    },
  })

  return NextResponse.json(toPosition(row), { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '로그인 필요' }, { status: 401 })

  const body = await req.json()
  const { id, strategy } = body
  if (!id || !strategy) return NextResponse.json({ error: '필수 필드 누락' }, { status: 400 })

  const existing = await prisma.position.findFirst({
    where: { id, userId: session.user.id, status: 'active' },
  })
  if (!existing) return NextResponse.json({ error: '활성 포지션 없음' }, { status: 404 })

  const row = await prisma.position.update({
    where: { id },
    data: {
      registeredAt:   new Date(),
      signal:         strategy.signal,
      summary:        strategy.summary,
      entryType:      strategy.buyStrategy.type,
      entries:        strategy.buyStrategy.entries,
      stopLoss:       strategy.buyStrategy.stopLoss,
      stopLossReason: strategy.buyStrategy.stopLossReason,
      targets:        strategy.sellStrategy.targets,
      risks:          strategy.risks,
      holding:        strategy.holding ?? null,
    },
  })

  return NextResponse.json(toPosition(row))
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '로그인 필요' }, { status: 401 })

  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id 필요' }, { status: 400 })

  const existing = await prisma.position.findFirst({
    where: { id, userId: session.user.id },
  })
  if (!existing) return NextResponse.json({ error: '포지션 없음' }, { status: 404 })

  await prisma.position.delete({ where: { id } })

  return NextResponse.json({ ok: true })
}
