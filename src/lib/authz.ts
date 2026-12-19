/**
 * 권한 판별 공통 함수
 *
 * - 관리자 이메일: ADMIN_EMAIL (없으면 ALLOWED_EMAILS 첫 번째 값)
 * - Cron 호출: Authorization: Bearer <CRON_SECRET>
 */
import { NextResponse, type NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from './auth'

export function getAdminEmail(): string | undefined {
  return process.env.ADMIN_EMAIL ?? process.env.ALLOWED_EMAILS?.split(',')[0]?.trim()
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const admin = getAdminEmail()
  return !!email && !!admin && email.toLowerCase() === admin.toLowerCase()
}

export function isCronRequest(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`
}

/** 세션이 관리자인지. 로그인 시 토큰에 넣은 isAdmin(관리자 이메일 + Google 로그인)을 본다. */
export function isAdminSession(session: unknown): boolean {
  return (session as { user?: { isAdmin?: boolean } } | null)?.user?.isAdmin === true
}

/** Cron 시크릿 또는 관리자 로그인 세션이면 true */
export async function isCronOrAdmin(req: NextRequest): Promise<boolean> {
  if (isCronRequest(req)) return true
  return isAdminSession(await getServerSession(authOptions))
}

/**
 * 관리자 전용 API 가드. 새 기능(토론·딥러닝 예측·성적표) API 는 모두 첫 줄에서 호출한다.
 * Tiingo 무료 플랜 데이터는 개인 내부 사용만 허용되므로, 승인된 다른 사용자에게도 응답하지 않는다.
 *
 *   const denied = await requireAdmin()
 *   if (denied) return denied
 */
export async function requireAdmin(): Promise<NextResponse | null> {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '로그인 필요' }, { status: 401 })
  if (!isAdminSession(session)) {
    return NextResponse.json({ error: '관리자 전용' }, { status: 403 })
  }
  return null
}
