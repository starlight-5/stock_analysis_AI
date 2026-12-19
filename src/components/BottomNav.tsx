'use client'
/**
 * BottomNav
 * 모바일 화면 하단에 고정되는 내비게이션 바.
 * 현재 경로(pathname)에 따라 활성 탭을 강조하며,
 * 세션 상태에 따라 로그인/로그아웃 항목을 조건부 표시한다.
 */

import { usePathname, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useEffect, useState } from 'react'

/** 하단 탭 선 아이콘 (24×24, currentColor) */
const ICONS: Record<string, React.ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  positions: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" /></>,
  recommendations: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  ml: <><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 5-6" /><circle cx="19" cy="8" r="1.5" /></>,
  admin: <><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
}

export default function BottomNav() {
  const pathname = usePathname()
  const router   = useRouter()
  const { data: session, status } = useSession()
  const isAdmin = (session?.user as any)?.isAdmin
  const [activeCount, setActiveCount] = useState(0)

  useEffect(() => {
    if (status !== 'authenticated') return
    const doFetch = async () => {
      try {
        const r    = await fetch('/api/positions')
        const data = await r.json()
        if (Array.isArray(data)) {
          setActiveCount(data.filter((p: { status: string }) => p.status === 'active').length)
        }
      } catch {}
    }
    doFetch()
  }, [pathname, status])

  if (status === 'unauthenticated' || pathname === '/login' || pathname === '/register') {
    return null
  }

  const tabs = [
    { path: '/',                 label: '홈',    icon: 'home' },
    { path: '/positions',        label: '포지션', icon: 'positions', badge: activeCount || undefined },
    { path: '/recommendations',  label: '추천',   icon: 'recommendations' },
    ...(isAdmin ? [
      { path: '/admin/ml',       label: '타점',   icon: 'ml' },
      { path: '/admin',          label: '관리',   icon: 'admin' },
    ] : []),
    { path: '/settings',         label: '설정',   icon: 'settings' },
  ]
  // 가장 길게 일치하는 탭 하나만 활성: /admin/ml 에서 '관리'까지 함께 켜지지 않게
  const activePath = tabs
    .filter(t => t.path === '/' ? pathname === '/' : pathname === t.path || pathname.startsWith(t.path + '/'))
    .reduce<string | null>((best, t) => (best && best.length >= t.path.length ? best : t.path), null)

  return (
    <nav style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 100,
      height: 64,
      background: 'var(--color-background-primary)',
      borderTop: '1px solid var(--color-border-tertiary)',
      display: 'flex', justifyContent: 'center',
    }}>
      <div style={{ display: 'flex', width: '100%', maxWidth: 720 }}>
        {tabs.map(tab => {
          const active = tab.path === activePath
          return (
            <button
              key={tab.path}
              onClick={() => router.push(tab.path)}
              aria-current={active ? 'page' : undefined}
              style={{
                flex: 1, position: 'relative',
                display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', gap: 4,
                background: 'none', border: 'none', cursor: 'pointer',
                color: active ? 'var(--color-accent-primary)' : 'var(--color-text-secondary)',
                transition: 'color 0.15s',
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'}
                fillOpacity={active ? 0.18 : 0} stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {ICONS[tab.icon]}
              </svg>
              <span style={{ fontSize: 11, fontWeight: active ? 700 : 500 }}>{tab.label}</span>

              {tab.badge != null && (
                <span style={{
                  position: 'absolute', top: 8, left: 'calc(50% + 8px)',
                  background: 'var(--color-up)', color: '#fff',
                  fontSize: 9, fontWeight: 700, lineHeight: 1,
                  padding: '2px 4px', borderRadius: 8, minWidth: 14, textAlign: 'center',
                }}>
                  {tab.badge}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
