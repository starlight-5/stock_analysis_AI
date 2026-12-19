'use client'
/**
 * LoginPage — Google 로그인 전용
 *   1) Google 로 로그인 → 승인된 이메일이면 바로 입장
 *   2) 승인되지 않은 계정이면 ?error=AccessDenied 로 돌아온다 → 같은 Google 이메일로 접근 요청
 *   관리자가 /admin 에서 승인하면 다시 Google 로 로그인한다.
 */
import { useState, Suspense } from 'react'
import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
    <path fill="#4285F4" d="M16.51 8H8.98v3h4.3c-.18 1-.74 1.48-1.6 2.04v2.01h2.6a7.8 7.8 0 002.38-5.88c0-.57-.05-.66-.15-1.18z"/>
    <path fill="#34A853" d="M8.98 17c2.16 0 3.97-.72 5.3-1.94l-2.6-2.01c-.72.48-1.63.76-2.7.76-2.07 0-3.83-1.4-4.46-3.29H1.86v2.07A8 8 0 008.98 17z"/>
    <path fill="#FBBC05" d="M4.52 10.52A4.8 4.8 0 014.27 9c0-.52.09-1.02.25-1.52V5.41H1.86A8 8 0 001 9c0 1.3.31 2.53.86 3.59l2.66-2.07z"/>
    <path fill="#EA4335" d="M8.98 4.18c1.17 0 2.23.4 3.06 1.2l2.3-2.3A8 8 0 001.86 5.4L4.52 7.48C5.15 5.59 6.91 4.18 8.98 4.18z"/>
  </svg>
)

const STEPS = [
  { n: 1, title: 'Google로 로그인', desc: '이메일 소유가 확인된 Google 계정만 받습니다.' },
  { n: 2, title: '접근 요청', desc: '처음이면 같은 Google 이메일로 요청을 보내 주세요.' },
  { n: 3, title: '관리자 승인 후 이용', desc: '승인되면 다시 Google로 로그인하면 됩니다.' },
]

function LoginContent() {
  const searchParams = useSearchParams()
  const errorCode    = searchParams.get('error')
  const denied       = errorCode === 'AccessDenied'
  const otherError   = !!errorCode && !denied

  const [requestEmail, setRequestEmail] = useState('')
  const [requested,    setRequested]    = useState(false)
  const [reqLoading,   setReqLoading]   = useState(false)
  const [reqError,     setReqError]     = useState('')
  const [signingIn,    setSigningIn]    = useState(false)

  const handleGoogle = () => {
    setSigningIn(true)
    signIn('google', { callbackUrl: '/' })
  }

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!requestEmail) return
    setReqLoading(true)
    setReqError('')
    try {
      const r = await fetch('/api/auth/request-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: requestEmail.trim() }),
      })
      if (!r.ok) {
        const data = await r.json().catch(() => ({}))
        setReqError(data.error ?? '요청을 보내지 못했습니다. 다시 시도해 주세요.')
      } else {
        setRequested(true)
      }
    } catch {
      setReqError('요청을 보내지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setReqLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(1200px 600px at 50% -10%, rgba(59,130,246,0.18), transparent 60%), var(--color-background-tertiary)',
      padding: 20,
    }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        {/* 로고 */}
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{
            width: 52, height: 52, margin: '0 auto 12px', borderRadius: 16,
            display: 'grid', placeItems: 'center',
            background: 'var(--color-accent-primary)', boxShadow: '0 8px 24px rgba(59,130,246,0.35)',
          }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 17l5-5 4 4 8-8" /><path d="M14 8h6v6" />
            </svg>
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.4px' }}>주식 분석</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 4 }}>AI 매매 전략 · 섹터 추천 · 포지션 추적</div>
        </div>

        {/* 로그인 카드 */}
        <div style={{
          background: 'var(--color-background-primary)', border: '1px solid var(--color-border-tertiary)',
          borderRadius: 'var(--radius-card)', padding: '28px 24px',
        }}>
          <h1 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700 }}>로그인</h1>
          <p style={{ margin: '0 0 20px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
            승인된 Google 계정으로 로그인하세요.
          </p>

          <button
            onClick={handleGoogle}
            disabled={signingIn}
            style={{
              width: '100%', padding: '12px', borderRadius: 10, border: 'none',
              background: '#fff', color: '#111', fontSize: 14, fontWeight: 700,
              cursor: signingIn ? 'wait' : 'pointer', opacity: signingIn ? 0.7 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
            }}
          >
            <GoogleIcon />
            {signingIn ? 'Google로 이동 중…' : 'Google로 계속하기'}
          </button>

          {otherError && (
            <p style={{ margin: '14px 0 0', fontSize: 13, color: 'var(--color-error-text)' }}>
              로그인 중 문제가 생겼습니다. 다시 시도해 주세요.
            </p>
          )}

          {/* 승인되지 않은 계정 → 접근 요청 */}
          {denied && !requested && (
            <form onSubmit={handleRequestAccess} style={{
              marginTop: 18, padding: 14, borderRadius: 10,
              background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.3)',
              display: 'flex', flexDirection: 'column', gap: 10,
            }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#FBBF24' }}>아직 승인되지 않은 계정입니다</div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4, lineHeight: 1.5 }}>
                  방금 로그인한 Google 이메일을 정확히 입력해 접근을 요청하세요. 다른 이메일로 요청하면 승인돼도 로그인되지 않습니다.
                </div>
              </div>
              <input
                type="email"
                required
                value={requestEmail}
                onChange={e => setRequestEmail(e.target.value)}
                placeholder="you@gmail.com"
                style={{
                  width: '100%', padding: '10px 12px', borderRadius: 8, boxSizing: 'border-box',
                  background: 'var(--color-background-tertiary)', border: '1px solid var(--color-border-secondary)',
                  color: 'var(--color-text-primary)', fontSize: 14, outline: 'none',
                }}
              />
              {reqError && <div style={{ fontSize: 12, color: 'var(--color-error-text)' }}>{reqError}</div>}
              <button
                type="submit"
                disabled={reqLoading || !requestEmail}
                style={{
                  padding: '10px', borderRadius: 8, border: 'none', fontSize: 13, fontWeight: 700,
                  background: reqLoading || !requestEmail ? 'var(--color-background-secondary)' : 'var(--color-accent-primary)',
                  color: reqLoading || !requestEmail ? 'var(--color-text-secondary)' : '#fff',
                  cursor: reqLoading || !requestEmail ? 'not-allowed' : 'pointer',
                }}
              >
                {reqLoading ? '요청 보내는 중…' : '관리자에게 접근 요청 보내기'}
              </button>
            </form>
          )}

          {requested && (
            <div style={{
              marginTop: 18, padding: '12px 14px', borderRadius: 10,
              background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.35)',
              fontSize: 13, color: 'var(--color-accent-light)', lineHeight: 1.5,
            }}>
              ✓ 접근 요청을 보냈습니다. 관리자가 승인하면 위의 Google 버튼으로 다시 로그인하세요.
            </div>
          )}
        </div>

        {/* 이용 순서 */}
        <div style={{
          marginTop: 14, padding: '16px 18px',
          background: 'var(--color-background-primary)', border: '1px solid var(--color-border-tertiary)',
          borderRadius: 'var(--radius-card)', display: 'flex', flexDirection: 'column', gap: 12,
        }}>
          {STEPS.map(s => (
            <div key={s.n} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <span style={{
                width: 22, height: 22, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center',
                fontSize: 12, fontWeight: 700, background: 'var(--color-background-secondary)', color: 'var(--color-accent-light)',
              }}>{s.n}</span>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{s.title}</div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>{s.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginContent />
    </Suspense>
  )
}
