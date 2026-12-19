/**
 * POST /api/auth/register — 중단됨 (410)
 *
 * 이메일 소유 확인 없이 누구나 아무 이메일로 비밀번호 계정을 만들 수 있었고, 로그인 허용은 이메일 문자열로만
 * 판단하므로 ① 승인됐지만 아직 가입하지 않은 이메일, ② DB 에 아직 없는 관리자 이메일을 남이 먼저 가입해
 * 가로챌 수 있었다. 신규 사용자는 Google(이메일 검증됨)로만 받는다. 기존 이메일 계정 로그인은 유지된다.
 */
import { NextResponse } from 'next/server'

export async function POST() {
  return NextResponse.json(
    { error: '이메일 가입은 중단되었습니다. Google 계정으로 로그인해 주세요.' },
    { status: 410 },
  )
}
