'use client'
/**
 * AdminGuard
 * 관리자만 볼 수 있는 화면을 감싼다. 비로그인 → /login, 로그인했지만 관리자가 아님 → 안내 문구.
 *
 * 투자 대가 토론 × 딥러닝 타점 분류(새 기능) 화면은 모두 이 가드를 쓴다.
 * 새 기능은 Tiingo 무료 플랜 데이터를 쓰는데, 라이선스가 '개인 내부 사용'만 허용하므로
 * 접근 승인을 받은 다른 사용자에게도 보여 주면 안 된다. 서버 쪽은 requireAdmin()(lib/authz.ts)으로 같이 막는다.
 */
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession()
  const router = useRouter()
  const isAdmin = !!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login')
  }, [status, router])

  if (status === 'loading') {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#666', fontSize: 14 }}>로딩 중...</div>
  }
  if (status === 'unauthenticated') return null
  if (!isAdmin) {
    return (
      <div style={{ minHeight: '60vh', display: 'grid', placeItems: 'center', color: 'var(--color-text-secondary)', fontSize: 14 }}>
        관리자만 볼 수 있는 화면입니다.
      </div>
    )
  }
  return <>{children}</>
}
