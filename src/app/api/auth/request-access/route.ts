/**
 * POST /api/auth/request-access
 * 비인가 사용자가 대시보드 접근 요청을 발송할 때 처리하는 엔드포인트.
 * - 새 이메일이면 pending 으로 등록, 거절됐던 이메일이면 다시 pending 으로 돌린다.
 * - 이미 승인됐거나 대기 중인 이메일은 상태를 바꾸지 않는다
 *   (예전에는 누구나 남의 이메일을 보내 승인 상태를 pending 으로 되돌려 로그인을 막을 수 있었다).
 * - 관리자는 /admin 화면에서 요청을 확인한다 (Discord 알림은 제거됨).
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

const EMAIL_RE = /^[^\s@`]{1,64}@[^\s@`]{1,190}\.[^\s@`]{2,}$/

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const email = typeof body?.email === 'string' ? body.email.trim() : ''  // 로그인 검사가 대소문자를 구분하므로 그대로 저장
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: '올바른 이메일이 필요합니다.' }, { status: 400 })
  }

  const existing = await prisma.accessRequest.findUnique({ where: { email } })
  // 승인·대기 중이면 아무것도 바꾸지 않는다. 응답은 같게 해서 상태를 알려 주지 않는다.
  if (existing && existing.status !== 'rejected') {
    return NextResponse.json({ ok: true })
  }

  if (existing) {
    await prisma.accessRequest.update({
      where: { email },
      data: { status: 'pending', requestedAt: new Date(), reviewedAt: null },
    })
  } else {
    await prisma.accessRequest.create({ data: { email } })
  }

  return NextResponse.json({ ok: true })
}
