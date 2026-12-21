'use client'
/**
 * "지금 진입 / 대기 / 비추천" 한 줄 판단. 관리자에게만 보인다 (API 가 403 이면 아무것도 그리지 않음).
 * 저장된 판단(전날 종가 기준)에 지금 가격과 이 화면의 전략(신호·1차 진입가·손절선)을 더해 최종 판단을 낸다.
 * 종목 화면 맨 위에 문장 한 줄 + 근거로 보여 준다.
 */
import { useEffect, useState } from 'react'
import { finalizeVerdict, type Verdict } from '@/lib/pipeline/verdict'
import type { StrategyResult } from '@/types/stock'

const LOOK: Record<Verdict, { sentence: string; color: string; bg: string; border: string }> = {
  enter: { sentence: '지금 진입할 만합니다.', color: 'var(--color-up)', bg: 'rgba(242,84,91,.08)', border: 'rgba(242,84,91,.28)' },
  wait: { sentence: '지금은 기다리는 편이 낫습니다.', color: 'var(--color-text-primary)', bg: 'var(--color-background-primary)', border: 'var(--color-border-secondary)' },
  avoid: { sentence: '진입하지 않는 편이 낫습니다.', color: 'var(--color-down)', bg: 'rgba(74,134,240,.08)', border: 'rgba(74,134,240,.28)' },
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
  const c = LOOK[v.verdict]
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: '14px 18px', borderRadius: 12, background: c.bg, border: `1px solid ${c.border}` }}>
      <i style={{ width: 8, height: 8, borderRadius: 2, background: c.color, marginTop: 7, flexShrink: 0 }} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, color: 'var(--color-text-sub)' }}>
          <b style={{ fontSize: 15, color: c.color, marginRight: 6 }}>{c.sentence}</b>
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{saved.date} 종가 기준 판정에 지금 가격을 더했습니다.</span>
        </div>
        <ul style={{ margin: '6px 0 0', paddingLeft: 16, fontSize: 13, lineHeight: 1.6, color: 'var(--color-text-sub)' }}>
          {v.reasons.slice(0, 4).map((r) => <li key={r}>{r}</li>)}
        </ul>
        <div style={{ marginTop: 4, fontSize: 11, color: 'var(--color-text-faint)' }}>
          참고용 규칙 판단이며 투자 권유가 아닙니다. 적중률은 종합 분석 화면의 성적표에서 확인합니다.
        </div>
      </div>
    </div>
  )
}
