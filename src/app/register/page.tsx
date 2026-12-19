'use client'
/**
 * 회원가입 안내 페이지
 * 이메일 본인 확인 절차가 없어 이메일·비밀번호 신규 가입은 막았다 (남의 이메일로 가입해 승인을 가로채는 문제).
 * 새 사용자는 Google 계정으로 로그인한 뒤 접근 요청을 보낸다. 기존 이메일 계정의 로그인은 그대로 된다.
 */
import { signIn } from 'next-auth/react'
import Link from 'next/link'

export default function RegisterPage() {
  const handleGoogle = () => signIn('google', { callbackUrl: '/' })

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--color-background-tertiary)',
      padding: '20px',
    }}>
      <div style={{
        width: '100%',
        maxWidth: 400,
        background: 'var(--color-background-primary)',
        border: '1px solid var(--color-border-secondary)',
        borderRadius: 12,
        padding: '40px 32px',
      }}>
        <h1 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 700, color: 'var(--color-text-primary)' }}>
          회원가입
        </h1>
        <p style={{ margin: '0 0 28px', color: 'var(--color-text-secondary)', fontSize: 13 }}>
          신규 가입은 Google 계정으로만 받습니다. 로그인 후 접근 요청을 보내 주세요.
        </p>

        <button onClick={handleGoogle} style={{
          width: '100%', padding: '11px',
          background: '#fff', color: '#111',
          border: 'none', borderRadius: 8,
          fontSize: 14, fontWeight: 600, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}>
          <svg width="18" height="18" viewBox="0 0 18 18">
            <path fill="#4285F4" d="M16.51 8H8.98v3h4.3c-.18 1-.74 1.48-1.6 2.04v2.01h2.6a7.8 7.8 0 002.38-5.88c0-.57-.05-.66-.15-1.18z"/>
            <path fill="#34A853" d="M8.98 17c2.16 0 3.97-.72 5.3-1.94l-2.6-2.01c-.72.48-1.63.76-2.7.76-2.07 0-3.83-1.4-4.46-3.29H1.86v2.07A8 8 0 008.98 17z"/>
            <path fill="#FBBC05" d="M4.52 10.52A4.8 4.8 0 014.27 9c0-.52.09-1.02.25-1.52V5.41H1.86A8 8 0 001 9c0 1.3.31 2.53.86 3.59l2.66-2.07z"/>
            <path fill="#EA4335" d="M8.98 4.18c1.17 0 2.23.4 3.06 1.2l2.3-2.3A8 8 0 001.86 5.4L4.52 7.48C5.15 5.59 6.91 4.18 8.98 4.18z"/>
          </svg>
          Google로 계속하기
        </button>

        <p style={{ margin: '20px 0 0', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: 13 }}>
          이미 계정이 있으신가요?{' '}
          <Link href="/login" style={{ color: 'var(--color-accent-light)', textDecoration: 'none' }}>로그인</Link>
        </p>
      </div>
    </div>
  )
}
