'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import StockChart from '@/components/StockChart'
import StrategyPanel from '@/components/StrategyPanel'
import IndicatorExplainer from '@/components/IndicatorExplainer'
import type { OHLCVBar, Indicators, StrategyResult, IndicatorSnapshot } from '@/types/stock'
import type { PriceData } from '@/types/price'
import { useRefreshTick } from '@/hooks/useRefreshTick'
import TickerIcon from '@/components/TickerIcon'
import { Card, HEADER_H, BOTTOM_NAV_H, upDown, signed } from '@/components/ui'

function deriveSnapshot(bars: OHLCVBar[], ind: Indicators): IndicatorSnapshot {
  const last = (arr: (number | null)[]) => arr[arr.length - 1] ?? null
  const close = bars[bars.length - 1].close
  const asOfDate = bars[bars.length - 1].date
  const bbUpper = last(ind.bollinger.upper)
  const bbLower = last(ind.bollinger.lower)
  const ma5  = last(ind.ma.ma5)
  const ma20 = last(ind.ma.ma20)
  return {
    asOfDate,
    close,
    rsi:       last(ind.rsi),
    macd:      last(ind.macd.macdLine),
    signal:    last(ind.macd.signalLine),
    histogram: last(ind.macd.histogram),
    bbUpper,
    bbMid:     last(ind.bollinger.mid),
    bbLower,
    bbPosition: bbUpper != null && bbLower != null && bbUpper !== bbLower
      ? (close - bbLower) / (bbUpper - bbLower) : null,
    ma5, ma20,
    ma60:  last(ind.ma.ma60),
    ma120: last(ind.ma.ma120),
    volumeRatio: ind.volumeRatio,
    maCrossState: ma5 != null && ma20 != null
      ? ma5 > ma20 ? 'above' : ma5 < ma20 ? 'below' : 'neutral'
      : 'neutral',
    maCrossDaysAgo: null,
    hv20: null, hv60: null, volatilityRegime: 'normal', bbWidthRatio: null,
    adx: null, adxTrend: null, atr14: null, obvDivergence: 'none', fibLevels: null,
  }
}

const SOURCE_LABEL: Record<string, string> = {
  yahoo:            'Yahoo Finance',
  korea_investment: '한국투자증권',
  mock:             '데모 데이터',
}

export default function StockDetailPage() {
  const params = useParams()
  const ticker = (params?.ticker as string ?? '').toUpperCase()
  const searchParams = useSearchParams()
  const preferSource = searchParams.get('from') === 'recommendation' ? 'recommendation' : undefined

  const [bars, setBars]               = useState<OHLCVBar[]>([])
  const [indicators, setInd]          = useState<Indicators | null>(null)
  const [stockName, setStockName]     = useState<string>('')
  const [dataSource, setSource]       = useState<string>('')
  const [loadingData, setLoadingData] = useState(true)
  const [dataError, setDataError]     = useState<string | null>(null)

  const [strategy, setStrategy]       = useState<StrategyResult | null>(null)
  const [snapshot, setSnapshot]       = useState<IndicatorSnapshot | null>(null)
  const [analyzing, setAnalyzing]     = useState(false)
  const [analyzeError, setAnalyzeError] = useState<string | null>(null)
  const [isFallback, setIsFallback]     = useState(false)
  const [fromCache, setFromCache]       = useState(false)
  const [fromDB, setFromDB]             = useState(false)
  const [fromRecommendation, setFromRecommendation] = useState(false)
  const [fixedAsOf, setFixedAsOf]       = useState<string | null>(null)
  const [previous, setPrevious]         = useState<StrategyResult | null>(null)
  const [isGeminiAnalysis, setIsGemini] = useState(false)

  // ── 실시간 현재가 (5분 tick 동기화) ────────────────────────────
  const [livePrice, setLivePrice]     = useState<PriceData | null>(null)
  const tick = useRefreshTick()

  useEffect(() => {
    if (!ticker) return
    const ctrl = new AbortController()
    fetch(`/api/prices?tickers=${ticker}`, { signal: ctrl.signal })
      .then(r => r.json())
      .then(data => { if (!ctrl.signal.aborted) setLivePrice(data[ticker] ?? null) })
      .catch(() => {})
    return () => ctrl.abort()
  }, [ticker, tick])

  useEffect(() => {
    if (!ticker) return
    setLoadingData(true)
    setDataError(null)

    fetch(`/api/stock?ticker=${ticker}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) throw new Error(data.error)
        setBars(data.bars)
        setInd(data.indicators)
        setSource(data.source)
        if (data.name) setStockName(data.name)
      })
      .catch((e) => setDataError(e.message))
      .finally(() => setLoadingData(false))
  }, [ticker])

  const runAnalyze = useCallback(async (force = false, entryPrice?: number, override = false) => {
    setAnalyzing(true)
    setIsGemini(force)
    setAnalyzeError(null)
    setIsFallback(false)
    try {
      const res = await fetch('/api/strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker, forceRefresh: force, entryPrice, preferSource, override }),
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      // strategy: null 이면 데이터 없음 — 빈 화면 유지
      if (data.strategy === null) return
      setStrategy(data.strategy)
      setSnapshot(data.snapshot)
      setIsFallback(!!data.fallbackMode)
      setFromCache(!!data.fromCache)
      setFromDB(!!data.fromDB)
      setFromRecommendation(!!data.fromRecommendation)
      setFixedAsOf(data.fromDaily ? data.fixedAsOf ?? null : null)
      setPrevious(data.previous ?? null)
    } catch (e: any) {
      setAnalyzeError(`분석에 실패했습니다: ${e.message}`)
    } finally {
      setAnalyzing(false)
    }
  }, [ticker, preferSource])

  // 페이지 진입 시 저장된 전략 자동 로드 (포지션 → 오늘의 추천 → 캐시 순, Gemini 재호출 없음)
  useEffect(() => {
    if (!ticker) return
    runAnalyze(false)
  }, [ticker, runAnalyze])

  // 버튼 클릭 → 항상 Gemini 재분석 (force=true)
  const handleAnalyze = useCallback((ep?: number) => {
    runAnalyze(true, ep)
  }, [runAnalyze])
  const handleRegenerate = useCallback(() => {
    runAnalyze(true, undefined, true)
  }, [runAnalyze])

  const buyEntries = strategy?.buyStrategy.entries.map((e, i) => ({
    price: e.price,
    label: strategy.buyStrategy.type === 'split' ? `매수${i + 1}` : '매수',
  })) ?? []

  const sellTargets = strategy?.sellStrategy.targets.map((t, i) => ({
    price: t.price,
    label: `목표${i + 1}`,
  })) ?? []

  // ── 시세 요약 (현재가는 실시간 → 없으면 마지막 일봉 종가) ──
  const isKR      = /^\d{6}$/.test(ticker)
  const lastBar   = bars.length ? bars[bars.length - 1] : null
  const prevClose = bars.length > 1 ? bars[bars.length - 2].close : null
  const curPrice  = livePrice?.price ?? lastBar?.close ?? null
  const chg       = curPrice != null && prevClose ? curPrice - prevClose : null
  const chgPct    = chg != null && prevClose ? (chg / prevClose) * 100 : null
  const fmt = (v: number) => isKR
    ? `${Math.round(v).toLocaleString('ko-KR')}원`
    : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const fmtVol = (v: number) => v >= 1e8 ? `${(v / 1e8).toFixed(1)}억` : v >= 1e4 ? `${(v / 1e4).toFixed(0)}만` : v.toLocaleString()

  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-background-tertiary)',
      paddingTop: HEADER_H + 16, paddingBottom: BOTTOM_NAV_H + 32,
    }}>
      <main style={{ maxWidth: 1280, margin: '0 auto', padding: '0 24px' }}>
        {/* ── 종목 머리 카드 ── */}
        <Card padding="18px 20px" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <a href="/" aria-label="목록으로" style={{
              color: 'var(--color-text-secondary)', fontSize: 18, textDecoration: 'none',
              width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center',
              background: 'var(--color-background-secondary)',
            }}>←</a>
            <TickerIcon ticker={ticker} size={44} market={isKR ? 'kr' : 'us'} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.3px' }}>{stockName || ticker}</span>
                {dataSource && (
                  <span style={{
                    fontSize: 11, padding: '2px 8px', borderRadius: 10,
                    background: dataSource === 'mock' ? 'var(--color-warning-bg)' : 'var(--color-background-secondary)',
                    color: dataSource === 'mock' ? 'var(--color-warning-text)' : 'var(--color-text-secondary)',
                  }}>
                    {SOURCE_LABEL[dataSource] ?? dataSource}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                {ticker} · {isKR ? '한국' : '미국'}
              </div>
            </div>
            <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
              <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.5px' }}>
                {curPrice != null ? fmt(curPrice) : '—'}
              </div>
              {chg != null && chgPct != null && (
                <div style={{ fontSize: 14, fontWeight: 600, color: upDown(chg) }}>
                  {chg >= 0 ? '▲' : '▼'} {fmt(Math.abs(chg))} ({signed(chgPct)}%)
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* 데이터 에러 */}
        {dataError && (
          <div style={{
            padding: '14px 16px', marginBottom: 16,
            background: 'var(--color-error-bg)', border: '0.5px solid var(--color-error-border)',
            borderRadius: 8, color: 'var(--color-error-text)', fontSize: 13, lineHeight: 1.6,
          }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>⚠️ 데이터 로드 실패</div>
            <div>{dataError}</div>
            {/한투|KOREA|KI|토큰|403|401/i.test(dataError) && (
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--color-warning-text)' }}>
                💡 한국투자증권 API 오류입니다.{' '}
                {/EGW00133/.test(dataError)
                  ? '1분 후 다시 시도해주세요 (토큰 발급 rate limit).'
                  : '.env.local의 KOREA_INVESTMENT_MODE=mock 설정 또는 API 키를 확인해주세요.'}
              </div>
            )}
          </div>
        )}

        {/* 분석 에러 */}
        {analyzeError && (
          <div style={{
            padding: '12px 16px', marginBottom: 16,
            background: 'var(--color-error-bg)', border: '0.5px solid var(--color-error-border)',
            borderRadius: 8, color: 'var(--color-error-text)', fontSize: 13,
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span>{analyzeError}</span>
            <button
              onClick={() => setAnalyzeError(null)}
              style={{ background: 'none', border: 'none', color: 'var(--color-error-text)', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}
            >
              ✕
            </button>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: 16, alignItems: 'start' }}>
          {/* ── 왼쪽: 차트 + 지표 해설 ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
            <Card title="차트 분석" action="일봉 · 이동평균 · 보조지표">
              {loadingData ? (
                <div style={{ height: 340, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                  <div style={{
                    width: 24, height: 24, borderRadius: '50%',
                    border: '2px solid var(--color-border-secondary)',
                    borderTopColor: 'var(--color-accent-primary)',
                    animation: 'spin 0.7s linear infinite',
                  }} />
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>데이터 로딩 중…</span>
                </div>
              ) : indicators && bars.length > 0 ? (
                <StockChart
                  bars={bars}
                  indicators={indicators}
                  buyEntries={buyEntries}
                  sellTargets={sellTargets}
                  stopLoss={strategy?.buyStrategy.stopLoss}
                />
              ) : (
                <div style={{ height: 340, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                  <span style={{ fontSize: 32 }}>📭</span>
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>데이터를 불러올 수 없습니다</span>
                  <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>지원하지 않는 티커이거나 API 오류일 수 있습니다</span>
                </div>
              )}
            </Card>
            {!loadingData && indicators && bars.length > 0 && (
              <Card title="지표 해설">
                <IndicatorExplainer snap={snapshot ?? deriveSnapshot(bars, indicators)} ticker={ticker} />
              </Card>
            )}
          </div>

          {/* ── 오른쪽: 오늘의 시세 + 전략 ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {lastBar && (
              <Card title="오늘의 시세" action={lastBar.date} padding="18px 20px">
                {([
                  ['시가', fmt(lastBar.open), prevClose != null ? lastBar.open - prevClose : null],
                  ['고가', fmt(lastBar.high), prevClose != null ? lastBar.high - prevClose : null],
                  ['저가', fmt(lastBar.low), prevClose != null ? lastBar.low - prevClose : null],
                  ['전일 종가', prevClose != null ? fmt(prevClose) : '—', null],
                  ['거래량', fmtVol(lastBar.volume), null],
                ] as [string, string, number | null][]).map(([label, value, diff]) => (
                  <div key={label} style={{
                    display: 'flex', justifyContent: 'space-between', padding: '7px 0',
                    borderBottom: '1px solid var(--color-border-tertiary)', fontSize: 13,
                  }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
                    <span style={{ fontWeight: 600, color: diff == null || diff === 0 ? 'var(--color-text-primary)' : upDown(diff) }}>{value}</span>
                  </div>
                ))}
              </Card>
            )}
            <StrategyPanel
              ticker={ticker}
              name={stockName || undefined}
              strategy={strategy}
              snapshot={snapshot}
              isLoading={analyzing}
              isFallback={isFallback}
              fromCache={fromCache}
              fromDB={fromDB}
              fromRecommendation={fromRecommendation}
              isGeminiAnalysis={isGeminiAnalysis}
              livePrice={livePrice?.price ?? null}
              liveExt={livePrice?.ext ?? null}
              onAnalyze={handleAnalyze}
              fixedAsOf={fixedAsOf}
              previous={previous}
              onRegenerate={handleRegenerate}
            />
          </div>
        </div>
      </main>
    </div>
  )
}
