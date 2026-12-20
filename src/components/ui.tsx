/**
 * 공통 화면 부품 — 브리핑 구조 · 작업대 디자인 (globals.css 토큰 사용)
 *
 * PageShell  : 위쪽 메뉴(56px)·아래 탭(좁은 화면 64px) 높이를 비우고, 작은 머리글 + 큰 제목 문장을 그린다
 * SectionHead: 구역 제목 줄 (왼쪽 제목, 오른쪽 작은 설명이나 버튼)
 * Sheet      : 테두리 있는 판. 안의 줄은 구분선으로 나눈다
 * Card       : 안쪽 여백이 있는 판. title 을 주면 머리줄을 그린다
 * SegTabs    : 사각 묶음 탭 (선택 하나)
 * Pill       : 색 점 + 굵은 글씨 (판정·신호 표시)
 * Btn        : 파란 기본 버튼 / line(테두리) / danger(위험)
 * Stat       : 라벨 + 큰 숫자 한 칸
 */
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'

export const HEADER_H = 56
export const BOTTOM_NAV_H = 64

export function PageShell({
  kicker, title, subtitle, actions, maxWidth = 1080, children,
}: {
  /** 제목 위 작은 글씨 (기준 시각, 범위 등) */
  kicker?: ReactNode
  title?: ReactNode
  /** 제목 아래 설명 문단 */
  subtitle?: ReactNode
  actions?: ReactNode
  maxWidth?: number
  children: ReactNode
}) {
  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-background-tertiary)',
      paddingTop: HEADER_H + 36, paddingBottom: BOTTOM_NAV_H + 48,
    }}>
      <div style={{ maxWidth, margin: '0 auto', padding: '0 24px' }}>
        {(title || actions || kicker) && (
          <div style={{ marginBottom: 24 }}>
            {kicker && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>{kicker}</div>}
            <div style={{
              display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
              gap: 16, flexWrap: 'wrap',
            }}>
              {title && <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-0.015em', lineHeight: 1.3 }}>{title}</h1>}
              {actions && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{actions}</div>}
            </div>
            {subtitle && <div style={{ marginTop: 10, fontSize: 14, color: 'var(--color-text-sub)', maxWidth: '62ch', lineHeight: 1.6 }}>{subtitle}</div>}
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

export function SectionHead({ title, aside, style }: { title: ReactNode; aside?: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12,
      margin: '36px 0 12px', ...style,
    }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
      {aside && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{aside}</div>}
    </div>
  )
}

export function Sheet({ children, style }: { children?: ReactNode; style?: CSSProperties }) {
  return (
    <section style={{
      background: 'var(--color-background-primary)',
      border: '1px solid var(--color-border-secondary)',
      borderRadius: 'var(--radius-card)',
      overflow: 'hidden',
      ...style,
    }}>
      {children}
    </section>
  )
}

/** Sheet 안의 한 줄 (아래 구분선) */
export const rowLine: CSSProperties = { borderBottom: '1px solid var(--color-border-tertiary)' }

export function Card({
  title, action, padding = 18, style, children,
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
      border: '1px solid var(--color-border-secondary)',
      borderRadius: 'var(--radius-card)',
      padding,
      ...style,
    }}>
      {(title || action) && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 8, marginBottom: 14,
        }}>
          {title && <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{title}</h2>}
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
      display: 'inline-flex', gap: 2, padding: 2, flexWrap: 'wrap',
      background: 'var(--color-background-tertiary)',
      border: '1px solid var(--color-border-secondary)', borderRadius: 8,
    }}>
      {options.map(o => {
        const on = o.key === value
        return (
          <button
            key={o.key}
            onClick={() => onChange(o.key)}
            aria-pressed={on}
            style={{
              padding: size === 'sm' ? '4px 9px' : '5px 11px',
              borderRadius: 6, border: 'none', cursor: 'pointer',
              fontSize: size === 'sm' ? 12 : 13, fontWeight: on ? 600 : 500,
              background: on ? 'var(--color-background-secondary)' : 'transparent',
              color: on ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              whiteSpace: 'nowrap',
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Pill({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color, whiteSpace: 'nowrap' }}>
      <i style={{ width: 7, height: 7, borderRadius: 2, background: 'currentColor', display: 'inline-block' }} />
      {children}
    </span>
  )
}

export function Btn({
  variant = 'primary', style, children, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'line' | 'danger' }) {
  const v: Record<string, CSSProperties> = {
    primary: { background: 'var(--color-accent-primary)', color: '#fff', border: '1px solid transparent', fontWeight: 600 },
    line: { background: 'var(--color-background-secondary)', color: 'var(--color-text-primary)', border: '1px solid var(--color-border-secondary)', fontWeight: 500 },
    danger: { background: 'transparent', color: 'var(--color-up)', border: '1px solid #4A2730', fontWeight: 500 },
  }
  return (
    <button
      {...rest}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8,
        fontSize: 13, whiteSpace: 'nowrap', cursor: rest.disabled ? 'not-allowed' : 'pointer',
        opacity: rest.disabled ? 0.6 : 1,
        ...v[variant], ...style,
      }}
    >
      {children}
    </button>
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
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 4 }}>{label}</div>
      <div className="bf-num" style={{ fontSize: 18, fontWeight: 600, color: color ?? 'var(--color-text-primary)' }}>{value}</div>
      {sub && <div style={{ fontSize: 12, marginTop: 2, color: color ?? 'var(--color-text-secondary)' }}>{sub}</div>}
    </div>
  )
}

/** 상승 빨강 / 하락 파랑 */
export const upDown = (v: number) => (v >= 0 ? 'var(--color-up)' : 'var(--color-down)')
export const signed = (v: number, digits = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`

/** 국내 종목(6자리) 여부와 가격 표시 */
export const isKRTicker = (t: string) => /^\d{6}$/.test(t)
export const fmtPrice = (ticker: string, p: number) =>
  isKRTicker(ticker)
    ? `${Math.round(p).toLocaleString('ko-KR')}원`
    : `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** 투자 신호 이름과 색 (빨강 계열 = 사자, 파랑 = 팔자) */
export const SIGNAL_META: Record<string, { label: string; color: string }> = {
  strong_buy:  { label: '강력매수', color: 'var(--color-up)' },
  buy:         { label: '매수',     color: 'var(--color-up)' },
  watch:       { label: '관망',     color: 'var(--color-text-secondary)' },
  sell:        { label: '매도',     color: 'var(--color-down)' },
  strong_sell: { label: '강력매도', color: 'var(--color-down)' },
}
