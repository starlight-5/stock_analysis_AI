/**
 * 공통 화면 부품 — 남색 카드형 디자인 (globals.css 토큰 사용)
 *
 * PageShell : 전역 헤더(48px)·하단 탭(64px) 높이를 비워 두고 제목 줄을 그린다
 * Card      : 둥근 카드. title 을 주면 머리줄(제목 + 오른쪽 액션)을 그린다
 * SegTabs   : 파란 알약 탭 (선택 하나)
 * Stat      : 라벨 + 큰 숫자 한 칸
 */
import type { CSSProperties, ReactNode } from 'react'

export const HEADER_H = 48
export const BOTTOM_NAV_H = 64

export function PageShell({
  title, subtitle, actions, maxWidth = 1200, children,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  maxWidth?: number
  children: ReactNode
}) {
  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-background-tertiary)',
      paddingTop: HEADER_H + 20, paddingBottom: BOTTOM_NAV_H + 32,
    }}>
      <div style={{ maxWidth, margin: '0 auto', padding: '0 24px' }}>
        {(title || actions) && (
          <div style={{
            display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
            gap: 12, flexWrap: 'wrap', marginBottom: 16,
          }}>
            <div>
              {title && <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.4px' }}>{title}</h1>}
              {subtitle && <div style={{ marginTop: 4, fontSize: 13, color: 'var(--color-text-secondary)' }}>{subtitle}</div>}
            </div>
            {actions && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{actions}</div>}
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

export function Card({
  title, action, padding = 20, style, children,
}: {
  title?: ReactNode
  action?: ReactNode
  padding?: number | string
  style?: CSSProperties
  children?: ReactNode
}) {
  return (
    <section style={{
      background: 'var(--color-background-primary)',
      border: '1px solid var(--color-border-tertiary)',
      borderRadius: 'var(--radius-card)',
      padding,
      ...style,
    }}>
      {(title || action) && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 8, marginBottom: 14,
        }}>
          {title && <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{title}</h2>}
          {action && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{action}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function SegTabs<T extends string>({
  options, value, onChange, size = 'md',
}: {
  options: { key: T; label: ReactNode }[]
  value: T
  onChange: (key: T) => void
  size?: 'sm' | 'md'
}) {
  return (
    <div style={{
      display: 'inline-flex', gap: 4, padding: 3, flexWrap: 'wrap',
      background: 'var(--color-background-secondary)', borderRadius: 22,
    }}>
      {options.map(o => {
        const on = o.key === value
        return (
          <button
            key={o.key}
            onClick={() => onChange(o.key)}
            aria-pressed={on}
            style={{
              padding: size === 'sm' ? '4px 12px' : '6px 14px',
              borderRadius: 18, border: 'none', cursor: 'pointer',
              fontSize: size === 'sm' ? 12 : 13, fontWeight: 600,
              background: on ? 'var(--color-accent-primary)' : 'transparent',
              color: on ? '#fff' : 'var(--color-text-secondary)',
              transition: 'all .15s', whiteSpace: 'nowrap',
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Stat({
  label, value, sub, color,
}: {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  color?: string
}) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.3px', color: color ?? 'var(--color-text-primary)' }}>{value}</div>
      {sub && <div style={{ fontSize: 12, marginTop: 4, color: color ?? 'var(--color-text-secondary)' }}>{sub}</div>}
    </div>
  )
}

/** 상승 빨강 / 하락 파랑 */
export const upDown = (v: number) => (v >= 0 ? 'var(--color-up)' : 'var(--color-down)')
export const signed = (v: number, digits = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`
