'use client'
/**
 * 가격 위치를 한 줄로 보여 주는 두 가지 그림
 *
 * PlanLadder : 매매 계획용. 손절선부터 마지막 목표가까지 막대 하나.
 *              파랑 = 손절선 ~ 가장 낮은 진입가(손실 구간), 회색 = 진입 구간, 빨강 = 1차 목표 ~ 마지막 목표.
 *              흰 세로선 = 지금 가격, 작은 눈금 = 분할 진입가.
 * TrailAxis  : 포지션용. 손절 · 평균가 · 목표 눈금 위에 지금 가격 점.
 *              점 색: 손절선 3% 이내 빨강, 평균가 위 초록, 그 밖 회색.
 */
import type { CSSProperties } from 'react'

function scale(values: number[], padRatio = 0.04) {
  const lo0 = Math.min(...values)
  const hi0 = Math.max(...values)
  const pad = (hi0 - lo0) * padRatio || lo0 * 0.02 || 1
  const lo = lo0 - pad
  const hi = hi0 + pad
  return (v: number) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))
}

export function PlanLadder({ stopLoss, entries, targets, current, fmt }: {
  stopLoss: number
  entries: { price: number }[]
  targets: { price: number }[]
  current: number | null
  fmt: (v: number) => string
}) {
  const entryPrices = entries.map(e => e.price).filter(p => p > 0)
  const targetPrices = targets.map(t => t.price).filter(p => p > 0)
  const lastTarget = targetPrices.length ? Math.max(...targetPrices) : null
  const firstTarget = targetPrices.length ? Math.min(...targetPrices) : null
  const lowestEntry = entryPrices.length ? Math.min(...entryPrices) : stopLoss
  const x = scale([stopLoss, ...entryPrices, ...targetPrices, ...(current != null ? [current] : [])], 0)

  const blueEnd = x(lowestEntry)
  const redStart = firstTarget != null ? x(firstTarget) : 100
  const bar: CSSProperties = {
    position: 'relative', height: 6, borderRadius: 3, margin: '10px 0 4px',
    background: `linear-gradient(90deg, var(--color-down) 0 ${blueEnd}%, #2A3343 ${blueEnd}% ${redStart}%, var(--color-up) ${redStart}%)`,
  }
  return (
    <div>
      <div style={bar}>
        {entryPrices.map((p, i) => (
          <i key={i} title={`${i + 1}차 진입 ${fmt(p)}`} style={{
            position: 'absolute', top: 1, left: `${x(p)}%`, width: 1, height: 4,
            background: 'rgba(231,235,243,.55)', transform: 'translateX(-50%)',
          }} />
        ))}
        {current != null && (
          <i aria-label={`지금 ${fmt(current)}`} style={{
            position: 'absolute', top: -4, left: `${x(current)}%`, width: 2, height: 14,
            background: 'var(--color-text-primary)', transform: 'translateX(-50%)',
          }} />
        )}
      </div>
      <div className="bf-num" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--color-text-secondary)', gap: 8 }}>
        <span style={{ color: 'var(--color-down)' }}>손절 {fmt(stopLoss)}</span>
        {current != null && <span>현재 {fmt(current)}</span>}
        <span style={{ color: 'var(--color-up)' }}>{lastTarget != null ? `목표 ${fmt(lastTarget)}` : ''}</span>
      </div>
    </div>
  )
}

export function TrailAxis({ stopLoss, avgEntry, target, current }: {
  stopLoss: number
  avgEntry: number | null
  target: number | null
  current: number | null
}) {
  const x = scale([stopLoss, ...(avgEntry != null ? [avgEntry] : []), ...(target != null ? [target] : []), ...(current != null ? [current] : [])], 0.06)
  const nearStop = current != null && (current - stopLoss) / stopLoss < 0.03
  const dot = nearStop ? 'var(--color-up)' : current != null && avgEntry != null && current >= avgEntry ? 'var(--color-ok)' : '#7C8597'
  const mark = (v: number, label: string, color: string) => (
    <span style={{
      position: 'absolute', top: 0, left: `${x(v)}%`, transform: 'translateX(-50%)',
      fontSize: 11, color, whiteSpace: 'nowrap', textAlign: 'center',
    }}>
      {label}
      <span style={{ display: 'block', margin: '2px auto 0', width: 2, height: 12, background: 'currentColor' }} />
    </span>
  )
  return (
    <div style={{ position: 'relative', height: 38 }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 16, height: 4, borderRadius: 2, background: '#2A3446' }} />
      {mark(stopLoss, '손절', 'var(--color-down)')}
      {avgEntry != null && mark(avgEntry, '평균가', 'var(--color-text-secondary)')}
      {target != null && mark(target, '목표', 'var(--color-up)')}
      {current != null && (
        <span aria-label="지금 가격" style={{
          position: 'absolute', top: 10, left: `${x(current)}%`, width: 16, height: 16, borderRadius: '50%',
          transform: 'translateX(-50%)', background: dot,
          border: '3px solid var(--color-background-primary)', boxShadow: '0 0 0 1px var(--color-border-secondary)',
        }} />
      )}
    </div>
  )
}
