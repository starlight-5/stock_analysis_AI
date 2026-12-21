'use client'
/**
 * 기술적 분석 — 오늘의 추천 · 거래대금 순위 · 뜨는 섹터를 한 화면 세 탭으로 모은다.
 * 추천은 섹터별 묶음, 종목마다 한 줄(신호 · 요약 · 진입/목표/손절).
 */
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import AuthGuard from '@/components/AuthGuard'
import RankingTable from '@/components/RankingTable'
import TrendingSectorsSection from '@/components/TrendingSectorsSection'
import { PageShell, Sheet, SegTabs, Btn, Pill, rowLine, fmtPrice, SIGNAL_META } from '@/components/ui'
import { useRankings } from '@/hooks/useRankings'
import { useWatchlist } from '@/hooks/useWatchlist'
import { useTrendingSectors } from '@/hooks/useTrendingSectors'
import type { SortMode, MarketTab } from '@/types/market'

interface StockRec {
  id: string
  ticker: string
  name: string
  market: 'US' | 'KR'
  reason: string
  signal: string
  fallback: boolean
  strategy: {
    summary: string
    buyStrategy: { entries: { price: number; ratio: number; reason: string }[]; stopLoss: number }
    sellStrategy: { targets: { price: number; ratio: number }[] }
  }
  snapshot: { close: number; rsi: number | null; ma20: number | null }
}

interface Sector { sectorId: string; sectorName: string; sectorEmoji: string; stocks: StockRec[] }
interface RecommendationsData { date: string; sectors: Sector[]; generatedAt: string; empty?: boolean }

type View = 'recs' | 'ranking' | 'sectors'
type SignalFilter = 'all' | 'strong_buy' | 'buy' | 'watch'

function RecRow({ s, last, onOpen }: Readonly<{ s: StockRec; last: boolean; onOpen: () => void }>) {
  const meta = SIGNAL_META[s.signal] ?? SIGNAL_META.watch
  const e1 = s.strategy.buyStrategy.entries[0]
  const t1 = s.strategy.sellStrategy.targets[0]
  const lv = (label: string, v: string, color?: string) => (
    <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
      {label}<b className="bf-num" style={{ display: 'block', fontSize: 14, fontWeight: 600, color: color ?? 'var(--color-text-primary)' }}>{v}</b>
    </span>
  )
  return (
    <button
      className="bf-rec bf-row"
      onClick={onOpen}
      style={{ width: '100%', padding: '14px 18px', background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', textAlign: 'left', ...(last ? {} : rowLine) }}
    >
      <span style={{ minWidth: 0 }}>
        <b style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{s.ticker}</b>
        <small style={{ display: 'block', fontSize: 12, color: 'var(--color-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {s.name}{s.fallback ? ', 규칙 기반' : ''}
        </small>
      </span>
      <Pill color={meta.color}>{meta.label}</Pill>
      <p className="bf-wide" style={{ margin: 0, fontSize: 13, color: 'var(--color-text-sub)', lineHeight: 1.55, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {s.strategy.summary || s.reason}
      </p>
      <span className="bf-wide" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {lv('진입', e1 ? fmtPrice(s.ticker, e1.price) : '—')}
        {lv('목표', t1 ? fmtPrice(s.ticker, t1.price) : '—', 'var(--color-up)')}
        {lv('손절', fmtPrice(s.ticker, s.strategy.buyStrategy.stopLoss), 'var(--color-down)')}
      </span>
    </button>
  )
}

function Discover() {
  const router = useRouter()
  const params = useSearchParams()
  const { data: session } = useSession()
  const isAdmin = !!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin
  const navigate = useCallback((path: string) => router.push(path), [router])

  const initialView = (['recs', 'ranking', 'sectors'] as View[]).find(v => v === params.get('view')) ?? 'recs'
  const [view, setView] = useState<View>(initialView)
  const [signal, setSignal] = useState<SignalFilter>('all')
  const [data, setData] = useState<RecommendationsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [genLog, setGenLog] = useState<string | null>(null)

  // 거래대금 순위
  const [marketTab, setMarketTab] = useState<MarketTab>('us')
  const [sortMode, setSortMode] = useState<SortMode>('dollar')
  const { rankings, error: rankError, loading: rankLoading, refreshing, lastUpdated } = useRankings(marketTab)
  const { watchedSet, add: addToWatchlist } = useWatchlist()
  const sorted = useMemo(() => rankings
    ? [...rankings].sort((a, b) => sortMode === 'dollar' ? b.dollarVolume - a.dollarVolume : b.volume - a.volume)
    : null, [rankings, sortMode])

  const trending = useTrendingSectors()

  const loadData = useCallback(() => {
    setLoading(true)
    fetch('/api/recommendations')
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [])
  useEffect(() => { loadData() }, [loadData])

  const changeView = (v: View) => {
    setView(v)
    router.replace(v === 'recs' ? '/recommendations' : `/recommendations?view=${v}`, { scroll: false })
  }

  async function handleGenerate() {
    setGenerating(true)
    setGenLog(null)
    try {
      const res = await fetch('/api/recommendations/generate')
      const json = await res.json()
      const last = json.log?.slice(-3).join('\n') ?? (json.error || '완료')
      setGenLog(`${json.totalDone ?? '?'}종목 처리됨, ${json.elapsed ?? ''}\n${last}`)
      loadData()
    } catch (e) {
      setGenLog(`생성 요청이 실패했습니다: ${(e as Error).message}`)
    } finally {
      setGenerating(false)
    }
  }

  const all = data?.sectors.flatMap(s => s.stocks) ?? []
  const groups = (data?.sectors ?? [])
    .map(s => ({ ...s, stocks: signal === 'all' ? s.stocks : s.stocks.filter(st => st.signal === signal) }))
    .filter(s => s.stocks.length > 0)
  const countOf = (sig: string) => all.filter(s => s.signal === sig).length

  const kicker = data?.date
    ? `${data.date}${data.generatedAt ? ` ${new Date(data.generatedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}` : ''}, 섹터 ETF 성과와 Gemini 분석`
    : '섹터 ETF 성과와 Gemini 분석'

  return (
    <AuthGuard>
      <PageShell
        kicker={kicker}
        title="오늘 살펴볼 종목"
        actions={
          <>
            <SegTabs value={view} onChange={changeView} options={[
              { key: 'recs', label: `추천${all.length ? ` ${all.length}` : ''}` },
              { key: 'ranking', label: '거래대금 순위' },
              { key: 'sectors', label: '뜨는 섹터' },
            ]} />
            {isAdmin && view === 'recs' && (
              <Btn variant="line" onClick={handleGenerate} disabled={generating}>{generating ? '생성 중…' : '이어서 생성'}</Btn>
            )}
          </>
        }
      >
        {genLog && (
          <pre style={{
            margin: '0 0 16px', fontSize: 12, color: 'var(--color-text-secondary)', fontFamily: 'inherit',
            background: 'var(--color-background-primary)', border: '1px solid var(--color-border-secondary)',
            borderRadius: 10, padding: '10px 14px', whiteSpace: 'pre-wrap', wordBreak: 'break-all',
          }}>{genLog}</pre>
        )}

        {view === 'recs' && (
          <>
            {all.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <SegTabs size="sm" value={signal} onChange={setSignal} options={[
                  { key: 'all', label: `전체 ${all.length}` },
                  { key: 'strong_buy', label: `강력매수 ${countOf('strong_buy')}` },
                  { key: 'buy', label: `매수 ${countOf('buy')}` },
                  { key: 'watch', label: `관망 ${countOf('watch')}` },
                ]} />
              </div>
            )}
            {loading && <Sheet style={{ padding: '40px 0', textAlign: 'center', color: 'var(--color-text-secondary)' }}>추천을 불러오는 중…</Sheet>}
            {!loading && (data?.empty || !data?.sectors?.length) && (
              <Sheet style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: 14 }}>
                오늘의 추천이 아직 없습니다. 매일 새벽에 새로 만듭니다. 그동안 <button onClick={() => changeView('ranking')} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--color-accent-light)', cursor: 'pointer', fontSize: 14 }}>거래대금 순위</button>를 확인해 보세요.
              </Sheet>
            )}
            {!loading && all.length > 0 && groups.length === 0 && (
              <Sheet style={{ padding: '32px 0', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: 14 }}>
                이 신호의 종목이 없습니다.
              </Sheet>
            )}
            {!loading && groups.map(g => (
              <div key={g.sectorId} style={{ marginBottom: 28 }}>
                <h3 style={{ margin: '0 0 8px 4px', fontSize: 13, fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                  {g.sectorName} {g.stocks.length}
                </h3>
                <Sheet>
                  {g.stocks.map((s, i) => (
                    <RecRow key={s.id} s={s} last={i === g.stocks.length - 1} onOpen={() => router.push(`/stock/${s.ticker}?from=recommendation`)} />
                  ))}
                </Sheet>
              </div>
            ))}
          </>
        )}

        {view === 'ranking' && (
          <RankingTable
            sorted={sorted}
            loading={rankLoading}
            error={rankError}
            refreshing={refreshing}
            lastUpdated={lastUpdated}
            marketTab={marketTab}
            setMarketTab={setMarketTab}
            sortMode={sortMode}
            setSortMode={setSortMode}
            watchedSet={watchedSet}
            addToWatchlist={addToWatchlist}
            navigate={navigate}
          />
        )}

        {view === 'sectors' && <TrendingSectorsSection data={trending} navigate={navigate} />}
      </PageShell>
    </AuthGuard>
  )
}

// useSearchParams 는 Suspense 경계 안에서만 정적 빌드가 된다
export default function DiscoverPage() {
  return <Suspense fallback={null}><Discover /></Suspense>
}
