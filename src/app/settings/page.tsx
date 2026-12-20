'use client'
/**
 * SettingsPage — 한 열 줄 목록
 *   내 계정   : 이름·로그인 방식·권한, 로그아웃
 *   사용자 관리: (관리자만) 관리 화면으로 이동
 *   계정 탈퇴 : 확인 후 모든 데이터 삭제
 */
import { useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { PageShell, SectionHead } from '@/components/ui'

export default function SettingsPage() {
  const { data: session, status } = useSession()
  const router  = useRouter()
  const isAdmin = !!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin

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

  const sheet: React.CSSProperties = {
    background: 'var(--color-background-primary)', border: '1px solid var(--color-border-secondary)',
    borderRadius: 'var(--radius-card)', overflow: 'hidden',
  }
  const srow: React.CSSProperties = {
    display: 'grid', gridTemplateColumns: '1fr auto', gap: 16, alignItems: 'center', padding: '14px 18px',
  }
  const lineBtn: React.CSSProperties = {
    padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap',
    background: 'var(--color-background-secondary)', color: 'var(--color-text-primary)', border: '1px solid var(--color-border-secondary)',
  }
  const sub: React.CSSProperties = { display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 2 }

  return (
    <PageShell title="설정" maxWidth={760}>
      <section style={sheet}>
        <div style={{ ...srow, gridTemplateColumns: 'auto 1fr auto', borderBottom: isAdmin ? '1px solid var(--color-border-tertiary)' : 0 }}>
          {user?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.image} alt="" style={{ width: 40, height: 40, borderRadius: '50%' }} />
          ) : (
            <div style={{ width: 40, height: 40, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--color-accent-primary)', color: '#fff', fontSize: 16, fontWeight: 700 }}>{initial}</div>
          )}
          <div style={{ minWidth: 0 }}>
            <b style={{ fontWeight: 600 }}>{user?.name ?? '사용자'}</b>
            <span style={{ ...sub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user?.email}, Google로 로그인, {isAdmin ? '관리자' : '승인된 사용자'}
            </span>
          </div>
          <button onClick={() => signOut({ callbackUrl: '/login' })} style={lineBtn}>로그아웃</button>
        </div>
        {isAdmin && (
          <div style={srow}>
            <div><b style={{ fontWeight: 600 }}>사용자 관리</b><span style={sub}>접근 요청 승인과 사용자 삭제</span></div>
            <button onClick={() => router.push('/admin')} style={lineBtn}>열기</button>
          </div>
        )}
      </section>

      <SectionHead title="계정" />
      <section style={sheet}>
        <div style={srow}>
          <div>
            <b style={{ fontWeight: 600 }}>계정 탈퇴</b>
            <span style={sub}>{isAdmin ? '관리자 계정은 탈퇴할 수 없습니다.' : '포지션과 관심종목이 모두 지워지고 되돌릴 수 없습니다.'}</span>
          </div>
          {!isAdmin && !confirm && (
            <button onClick={() => setConfirm(true)} style={{ ...lineBtn, background: 'transparent', color: 'var(--color-up)', border: '1px solid #4A2730' }}>탈퇴</button>
          )}
        </div>
        {!isAdmin && confirm && (
          <div style={{ padding: '14px 18px', borderTop: '1px solid var(--color-border-tertiary)', background: 'var(--color-error-bg)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-error-text)', fontWeight: 500 }}>
              정말 탈퇴할까요? 포지션·관심종목·계정 정보가 모두 지워지고 되돌릴 수 없습니다.
            </p>
            {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--color-error-text)' }}>{error}</p>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={handleDelete}
                disabled={loading}
                style={{ ...lineBtn, background: 'var(--color-up)', color: '#fff', border: 'none', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer' }}
              >
                {loading ? '지우는 중…' : '탈퇴하고 모두 지우기'}
              </button>
              <button onClick={() => { setConfirm(false); setError(null) }} disabled={loading} style={lineBtn}>취소</button>
            </div>
          </div>
        )}
      </section>
    </PageShell>
  )
}
