/**
 * /register — 회원가입은 따로 없다. 새 사용자는 Google 로 로그인한 뒤 접근 요청을 보낸다.
 * 예전 링크로 들어온 사람은 로그인 페이지로 보낸다.
 */
import { redirect } from 'next/navigation'

export default function RegisterPage() {
  redirect('/login')
}
