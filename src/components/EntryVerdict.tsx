'use client'
/**
 * "지금 진입 / 대기 / 비추천" 한 줄 판단. 관리자에게만 보인다 (API 가 403 이면 아무것도 그리지 않음).
 * 저장된 판단(전날 종가 기준)에 지금 가격과 이 화면의 전략(신호·1차 진입가·손절선)을 더해 최종 판단을 낸다.
 */
import { useEffect, useState } from 'react'
import { finalizeVerdict, VERDICT_LABEL, type Verdict } from '@/lib/pipeline/verdict'
import type { StrategyResult } from '@/types/stock'

const COLORS: Record<Verdict, { bg: string; fg: string; border: string }> = {
  enter: { bg: '#1D9E7518', fg: 'var(--color-positive-dark)', border: '#1D9E7550' },
  wait: { bg: 'var(--color-background-secondary)', fg: 'var(--color-text-primary)', border: 'var(--color-border-secondary)' },
  avoid: { bg: '#E24B4A14', fg: 'var(--color-negative-dark)', border: '#E24B4A50' },
}

interface Saved { date: string; verdict: Verdict; reasons: string[] }

export default function EntryVerdict({ ticker, strategy, price, fmt }: Readonly<{
  ticker: string
  strategy: StrategyResult | null
  price: number | null
  fmt: (v: number) => string
}>) {
  const [saved, setSaved] = useState<Saved | null>(null)
  useEffect(() => {
    if (/^\d{6}$/.test(ticker)) return // 국내 종목은 대상 아님
    let alive = true
    fetch(`/api/verdict?ticker=${encodeURIComponent(ticker)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.verdict) setSaved(j) })
      .catch(() => {})
    return () => { alive = false }
  }, [ticker])
  if (!saved) return null

  const entries = strategy?.buyStrategy.entries ?? []
  const v = finalizeVerdict(saved, {
    price,
    signal: strategy?.signal ?? null,
    firstEntry: entries.length ? Math.max(...entries.map((e) => e.price)) : null,
    stopLoss: strategy?.buyStrategy.stopLoss ?? null,
    fmt,
  })
  const c = COLORS[v.verdict]
  return (
    <div style={{ padding: '12px 14px', borderRadius: 10, background: c.bg, border: `1px solid ${c.border}`, marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 16, fontWeight: 800, color: c.fg }}>{VERDICT_LABEL[v.verdict]}</span>
        <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>진입 판단 · {saved.date} 종가 기준 + 현재가</span>
      </div>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, lineHeight: 1.6, color: 'var(--color-text-secondary)' }}>
        {v.reasons.slice(0, 4).map((r) => <li key={r}>{r}</li>)}
      </ul>
      <div style={{ marginTop: 4, fontSize: 10, color: 'var(--color-text-tertiary, var(--color-text-secondary))' }}>
        참고용 규칙 판단이며 투자 권유가 아닙니다. 적중률은 관리자 &gt; 타점 성적표에서 확인합니다.
      </div>
    </div>
  )
}
