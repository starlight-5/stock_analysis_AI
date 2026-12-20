'use client'
/**
 * usePositions
 * 내 포지션(체결 정보 포함)과 활성 포지션의 현재가를 가져온다.
 * 현재가는 공용 5분 tick 에 맞춰 다시 받는다. 오늘 화면과 포지션 화면이 함께 쓴다.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Position } from '@/types/stock'
import type { PriceData } from '@/types/price'
import { useRefreshTick } from './useRefreshTick'
import { avgFilledEntry, filledRatio, lowSinceRegistration, normalizeRatios } from '@/lib/positionMath'

export function usePositions() {
  const [positions, setPositions] = useState<Position[]>([])
  const [prices, setPrices] = useState<Record<string, PriceData | null>>({})
  const [loaded, setLoaded] = useState(false)
  const tick = useRefreshTick()

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/positions?withFills=1', { cache: 'no-store' })
      const data = await r.json()
      if (Array.isArray(data)) setPositions(data)
    } catch {}
    setLoaded(true)
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const active = positions.filter(p => p.status === 'active')
    if (!active.length) return
    const ctrl = new AbortController()
    fetch(`/api/prices?tickers=${active.map(p => p.ticker).join(',')}`, { signal: ctrl.signal })
      .then(r => r.json())
      .then(d => { if (!ctrl.signal.aborted) setPrices(d) })
      .catch(() => {})
    return () => ctrl.abort()
  }, [positions, tick])

  const close = useCallback(async (id: string) => {
    await fetch(`/api/positions?id=${id}`, { method: 'DELETE' })
    setPositions(prev => prev.map(p => p.id === id ? { ...p, status: 'closed' as const } : p))
  }, [])

  return { positions, prices, loaded, close, reload: load }
}

/**
 * 체결 기준 진입 상태. 등록 이후 최저가(일봉 최저가와 현재가 중 낮은 값)가 닿은 차수만 체결로 본다.
 * 평균 진입가 = 체결된 차수만의 비중 가중 평균 (아직 체결 없음 → null).
 */
export function fillStateOf(pos: Position, cur: number | null) {
  const entries = normalizeRatios(pos.entries)
  const low = lowSinceRegistration(pos.barLowSinceEntry, cur)
  const filledCount = entries.filter(e => low != null && low <= e.price).length
  return { entries, low, avgEntry: avgFilledEntry(entries, low), filledPct: filledRatio(entries, low), filledCount }
}

/** 변화율 (%) : from → to */
export const pctChange = (from: number, to: number) => ((to - from) / from) * 100
