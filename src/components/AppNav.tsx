'use client'
/**
 * AppNav
 * 넓은 화면: 위쪽 고정 막대 하나에 로고 · 탭(오늘/기술적 분석/포지션/[종합 분석/캘린더/관리]) · 종목 검색 · 내 계정 메뉴.
 * 좁은 화면(900px 이하): 위쪽 막대에는 로고·검색·계정만 두고, 탭은 아래 고정 막대로 옮긴다.
 * 로그인 화면과 비로그인 상태에서는 그리지 않는다.
 */
import { usePathname, useRouter } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { useEffect, useState } from 'react'
import SearchBar from './SearchBar'
import { HEADER_H, BOTTOM_NAV_H } from './ui'

interface Tab { path: string; label: string; badge?: number }

export default function AppNav() {
  const pathname = usePathname()
  const router = useRouter()
  const { data: session, status } = useSession()
  const isAdmin = !!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin
  const [activeCount, setActiveCount] = useState(0)
  const [alertCount, setAlertCount] = useState(0)
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    if (status !== 'authenticated') return
    fetch('/api/positions')
      .then(r => r.json())
      .then(d => { if (Array.isArray(d)) setActiveCount(d.filter((p: { status: string }) => p.status === 'active').length) })
      .catch(() => {})
  }, [pathname, status])

  // 실적·지표 일정을 손봐야 하면 '캘린더'에 개수를 붙인다
  useEffect(() => {
    if (!isAdmin) return
    fetch('/api/admin/calendar?alerts=1')
      .then(r => r.json())
      .then(d => setAlertCount(d.alerts?.length ?? 0))
      .catch(() => {})
  }, [isAdmin])

  useEffect(() => { setMenu(false) }, [pathname])

  if (status !== 'authenticated' || pathname === '/login' || pathname === '/register') return null

  const tabs: Tab[] = [
    { path: '/', label: '오늘' },
    { path: '/recommendations', label: '기술적 분석' },
    { path: '/positions', label: '포지션', badge: activeCount || undefined },
    ...(isAdmin ? [
      { path: '/admin/ml', label: '종합 분석' },
      { path: '/admin/calendar', label: '캘린더', badge: alertCount || undefined },
      { path: '/admin', label: '관리' },
    ] : []),
  ]
  const bottomTabs: Tab[] = [...tabs.filter(t => t.path !== '/admin'), { path: '/settings', label: '설정' }]
  // 가장 길게 일치하는 탭 하나만 켠다 (/admin/ml 에서 '관리'까지 켜지지 않게)
  const activeOf = (list: Tab[]) => list
    .filter(t => t.path === '/' ? pathname === '/' : pathname === t.path || pathname.startsWith(t.path + '/'))
    .reduce<string | null>((best, t) => (best && best.length >= t.path.length ? best : t.path), null)
  const active = activeOf(tabs)
  const activeBottom = activeOf(bottomTabs)

  const initial = (session?.user.name?.[0] ?? session?.user.email?.[0] ?? '?').toUpperCase()

  return (
    <>
      <header style={{
        position: 'fixed', top: 0, left: 0, right: 0, height: HEADER_H, zIndex: 100,
        background: 'rgba(13,18,28,.92)', backdropFilter: 'blur(8px)',
        borderBottom: '1px solid var(--color-border-secondary)',
      }}>
        <div style={{ maxWidth: 1080, height: '100%', margin: '0 auto', padding: '0 24px', display: 'flex', alignItems: 'center', gap: 28 }}>
          <a href="/" style={{ fontSize: 17, fontWeight: 700, color: 'var(--color-text-primary)', textDecoration: 'none', whiteSpace: 'nowrap' }}>
            주식 분석
          </a>
          <nav className="nav-tabs" aria-label="주 메뉴" style={{ gap: 4, height: '100%' }}>
            {tabs.map(t => {
              const on = t.path === active
              return (
                <button
                  key={t.path}
                  onClick={() => router.push(t.path)}
                  aria-current={on ? 'page' : undefined}
                  style={{
                    position: 'relative', height: '100%', padding: '0 12px', background: 'none', border: 'none',
                    cursor: 'pointer', fontSize: 14, whiteSpace: 'nowrap',
                    fontWeight: on ? 700 : 500, color: on ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  }}
                >
                  {t.label}
                  {t.badge != null && (
                    <span className="bf-num" style={{
                      marginLeft: 6, fontSize: 11, padding: '0 6px', borderRadius: 9,
                      background: 'var(--color-background-secondary)', color: 'var(--color-text-primary)',
                    }}>{t.badge}</span>
                  )}
                  {on && <span style={{ position: 'absolute', left: 12, right: 12, bottom: -1, height: 2, background: 'var(--color-accent-primary)' }} />}
                </button>
              )
            })}
          </nav>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="nav-search"><SearchBar /></div>
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setMenu(o => !o)}
                aria-label="내 계정"
                aria-expanded={menu}
                style={{
                  width: 30, height: 30, borderRadius: '50%', border: 'none', cursor: 'pointer', padding: 0,
                  background: 'var(--color-accent-primary)', color: '#fff', fontSize: 13, fontWeight: 700,
                  overflow: 'hidden', display: 'grid', placeItems: 'center',
                }}
              >
                {session?.user.image
                  ? <img src={session.user.image} alt="" style={{ width: 30, height: 30 }} />
                  : initial}
              </button>
              {menu && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 110 }} onClick={() => setMenu(false)} />
                  <div style={{
                    position: 'absolute', top: 40, right: 0, minWidth: 200, zIndex: 120, overflow: 'hidden',
                    background: 'var(--color-background-primary)', border: '1px solid var(--color-border-secondary)',
                    borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,.45)',
                  }}>
                    <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--color-border-tertiary)' }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{session?.user.name ?? '내 계정'}</div>
                      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{isAdmin ? '관리자' : '사용자'}</div>
                    </div>
                    {[['설정', '/settings'], ...(isAdmin ? [['사용자 관리', '/admin']] : [])].map(([label, path]) => (
                      <button key={path} onClick={() => router.push(path)} style={menuItem}>{label}</button>
                    ))}
                    <button onClick={() => signOut({ callbackUrl: '/login' })} style={{ ...menuItem, color: 'var(--color-up)', borderTop: '1px solid var(--color-border-tertiary)' }}>
                      로그아웃
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <nav className="nav-bottom" aria-label="주 메뉴" style={{
        position: 'fixed', left: 0, right: 0, bottom: 0, height: BOTTOM_NAV_H, zIndex: 100,
        background: 'var(--color-background-primary)', borderTop: '1px solid var(--color-border-secondary)',
      }}>
        {bottomTabs.map(t => {
          const on = t.path === activeBottom
          return (
            <button
              key={t.path}
              onClick={() => router.push(t.path)}
              aria-current={on ? 'page' : undefined}
              style={{
                flex: 1, whiteSpace: 'nowrap', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12,
                fontWeight: on ? 700 : 500, color: on ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                borderTop: on ? '2px solid var(--color-accent-primary)' : '2px solid transparent',
              }}
            >
              {t.label}{t.badge != null && <span className="bf-num" style={{ marginLeft: 4, fontSize: 11, color: 'var(--color-text-secondary)' }}>{t.badge}</span>}
            </button>
          )
        })}
      </nav>
    </>
  )
}

const menuItem: React.CSSProperties = {
  display: 'block', width: '100%', padding: '10px 14px', background: 'none', border: 'none',
  textAlign: 'left', fontSize: 13, color: 'var(--color-text-primary)', cursor: 'pointer',
}
