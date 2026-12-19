/**
 * GET /api/cron/ml-daily — 5단계 일일 파이프라인 한 조각 (src/lib/pipeline/run.ts).
 * Vercel Cron 이 UTC 22·23·00·01·02시에 부르고(vercel.json), 매번 남은 일을 이어서 한다. 다 끝난 날은 바로 돌아간다.
 * Cron 시크릿 또는 관리자 로그인으로만 실행된다. 관리자는 ?date=YYYY-MM-DD 로 특정 거래일을 다시 이어 돌릴 수 있다.
 */
import { NextResponse, type NextRequest } from 'next/server'
import { isCronOrAdmin } from '@/lib/authz'
import { runDaily } from '@/lib/pipeline/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  if (!(await isCronOrAdmin(req))) return NextResponse.json({ error: '권한 없음' }, { status: 401 })
  const date = req.nextUrl.searchParams.get('date')
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: '날짜 형식' }, { status: 400 })
  const r = await runDaily({ date: date ?? undefined })
  return NextResponse.json(r, { status: r.status === 'error' ? 500 : 200 })
}
