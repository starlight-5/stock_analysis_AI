'use client'
/**
 * SettingsPage — 왼쪽 메뉴 + 오른쪽 내용 카드
 *   계정 정보 : 프로필, 로그인 방식, 로그아웃
 *   관리자    : (관리자만) 접근 요청 관리 화면으로 이동
 *   계정 관리 : 계정 탈퇴
 */
import { useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { PageShell, Card } from '@/components/ui'

type Section = 'account' | 'admin' | 'danger'

export default function SettingsPage() {
  const { data: session, status } = useSession()
  const router  = useRouter()
  const isAdmin = !!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin

  const [section,  setSection]  = useState<Section>('account')
  const [confirm,  setConfirm]  = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)

  if (status === 'unauthenticated') { router.push('/login'); return null }
  if (status === 'loading') return (
    <div style={{ minHeight: '100vh', background: 'var(--color-background-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ color: 'var(--color-text-secondary)', fontSize: 14 }}>로딩 중...</span>
    </div>
  )

  const handleDelete = async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch('/api/auth/delete-account', { method: 'DELETE' })
      const data = await r.json()
      if (data.error) { setError(data.error); setLoading(false); return }
      await signOut({ callbackUrl: '/login' })
    } catch {
      setError('오류가 발생했습니다. 다시 시도해주세요.')
      setLoading(false)
    }
  }

  const user = session?.user
  const initial = (user?.name?.[0] ?? user?.email?.[0] ?? '?').toUpperCase()

  const MENU: { key: Section; label: string; icon: string }[] = [
    { key: 'account', label: '계정 정보', icon: '👤' },
    ...(isAdmin ? [{ key: 'admin' as const, label: '관리자', icon: '🛡️' }] : []),
    { key: 'danger', label: '계정 관리', icon: '⚠️' },
  ]

  const row = (label: string, value: React.ReactNode) => (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
      padding: '12px 0', borderBottom: '1px solid var(--color-border-tertiary)', fontSize: 14,
    }}>
      <span style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
      <span style={{ fontWeight: 600, textAlign: 'right' }}>{value}</span>
    </div>
  )

  return (
    <PageShell title="설정" maxWidth={960}>
      <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        {/* ── 왼쪽 메뉴 ── */}
        <Card padding={8}>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {MENU.map(m => {
              const on = m.key === section
              return (
                <button
                  key={m.key}
                  onClick={() => setSection(m.key)}
                  aria-current={on ? 'page' : undefined}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '11px 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
                    background: on ? 'rgba(59,130,246,0.16)' : 'transparent',
                    color: on ? 'var(--color-accent-light)' : 'var(--color-text-primary)',
                    fontSize: 14, fontWeight: on ? 700 : 500, textAlign: 'left',
                  }}
                >
                  <span aria-hidden>{m.icon}</span>{m.label}
                </button>
              )
            })}
          </nav>
        </Card>

        {/* ── 오른쪽 내용 ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {section === 'account' && (
            <Card title="계정 정보">
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 8 }}>
                {user?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.image} alt="" style={{ width: 56, height: 56, borderRadius: '50%' }} />
                ) : (
                  <div style={{
                    width: 56, height: 56, borderRadius: '50%', display: 'grid', placeItems: 'center',
                    background: 'var(--color-accent-primary)', color: '#fff', fontSize: 22, fontWeight: 700,
                  }}>{initial}</div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {user?.name ?? '사용자'}
                    {isAdmin && (
                      <span style={{
                        fontSize: 11, padding: '2px 8px', borderRadius: 10, fontWeight: 600,
                        background: 'rgba(59,130,246,0.16)', color: 'var(--color-accent-light)',
                      }}>관리자</span>
                    )}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 2 }}>{user?.email}</div>
                </div>
                <button
                  onClick={() => signOut({ callbackUrl: '/login' })}
                  style={{
                    marginLeft: 'auto', padding: '8px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600,
                    background: 'var(--color-background-secondary)', color: 'var(--color-text-primary)',
                    border: '1px solid var(--color-border-secondary)', cursor: 'pointer',
                  }}
                >
                  로그아웃
                </button>
              </div>
              {row('이메일', user?.email ?? '—')}
              {row('권한', isAdmin ? '관리자' : '승인된 사용자')}
            </Card>
          )}

          {section === 'admin' && isAdmin && (
            <Card title="관리자">
              <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                접근 요청 승인·거절과 사용자 차단은 관리 화면에서 합니다.
              </p>
              <button
                onClick={() => router.push('/admin')}
                style={{
                  padding: '10px 18px', borderRadius: 10, fontSize: 13, fontWeight: 600,
                  background: 'var(--color-accent-primary)', color: '#fff', border: 'none', cursor: 'pointer',
                }}
              >
                관리 화면 열기 →
              </button>
            </Card>
          )}

          {section === 'danger' && (
            <Card title="계정 탈퇴">
              <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                탈퇴 시 포지션, 관심종목 등 모든 데이터가 영구 삭제됩니다.
              </p>

              {isAdmin ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--color-warning-text)' }}>
                  관리자 계정은 탈퇴할 수 없습니다.
                </p>
              ) : !confirm ? (
                <button
                  onClick={() => setConfirm(true)}
                  style={{
                    padding: '9px 20px', borderRadius: 10, fontSize: 13, fontWeight: 600,
                    background: 'var(--color-error-bg)', color: 'var(--color-error-text)',
                    border: '1px solid var(--color-error-border)', cursor: 'pointer',
                  }}
                >
                  계정 탈퇴
                </button>
              ) : (
                <div style={{
                  background: 'var(--color-error-bg)', border: '1px solid var(--color-error-border)',
                  borderRadius: 10, padding: '14px',
                  display: 'flex', flexDirection: 'column', gap: 12,
                }}>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--color-error-text)', fontWeight: 500 }}>
                    정말 탈퇴하시겠습니까? 이 작업은 되돌릴 수 없습니다.
                  </p>
                  {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--color-error-text)' }}>{error}</p>}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      onClick={handleDelete}
                      disabled={loading}
                      style={{
                        padding: '8px 20px', borderRadius: 8, fontSize: 13, fontWeight: 600,
                        background: loading ? 'var(--color-border-secondary)' : 'var(--color-negative-dark)', color: '#fff',
                        border: 'none', cursor: loading ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {loading ? '처리 중...' : '탈퇴 확인'}
                    </button>
                    <button
                      onClick={() => { setConfirm(false); setError(null) }}
                      disabled={loading}
                      style={{
                        padding: '8px 20px', borderRadius: 8, fontSize: 13, fontWeight: 600,
                        background: 'none', color: 'var(--color-text-secondary)',
                        border: '1px solid var(--color-border-secondary)', cursor: 'pointer',
                      }}
                    >
                      취소
                    </button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </PageShell>
  )
}
