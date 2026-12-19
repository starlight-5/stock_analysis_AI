/**
 * 권한 판별 공통 함수
 *
 * - 관리자 이메일: ADMIN_EMAIL (없으면 ALLOWED_EMAILS 첫 번째 값)
 * - Cron 호출: Authorization: Bearer <CRON_SECRET>
 */
import type { NextRequest } from 'next/server'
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

