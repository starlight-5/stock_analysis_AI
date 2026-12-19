'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import AuthGuard from '@/components/AuthGuard'
import TickerIcon from '@/components/TickerIcon'
import { PageShell, Card, SegTabs, Stat } from '@/components/ui'

const IS_KR = (t: string) => /^\d{6}$/.test(t)

const SIGNAL_META: Record<string, { label: string; color: string; bg: string }> = {
  strong_buy:  { label: '강력매수', color: '#34D399', bg: 'rgba(52,211,153,0.16)' },
  buy:         { label: '매수',     color: '#86EFAC', bg: 'rgba(134,239,172,0.12)' },
  watch:       { label: '관망',     color: '#FBBF24', bg: 'rgba(251,191,36,0.12)' },
  sell:        { label: '매도',     color: '#F87171', bg: 'rgba(248,113,113,0.12)' },
  strong_sell: { label: '강력매도', color: '#EF4444', bg: 'rgba(239,68,68,0.16)' },
}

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

interface Sector {
  sectorId: string
  sectorName: string
  sectorEmoji: string
  stocks: StockRec[]
}

interface RecommendationsData {
  date: string
  sectors: Sector[]
  generatedAt: string
  empty?: boolean
}

function fmtPrice(ticker: string, p: number) {
  return IS_KR(ticker)
    ? `${Math.round(p).toLocaleString('ko-KR')}원`
    : `$${p.toFixed(2)}`
}

function StockCard({ stock }: { stock: StockRec }) {
  const router = useRouter()
  const meta = SIGNAL_META[stock.signal] ?? SIGNAL_META.watch
  const snap = stock.snapshot
  const firstEntry = stock.strategy.buyStrategy.entries[0]
  const firstTarget = stock.strategy.sellStrategy.targets[0]

  return (
    <div
      onClick={() => router.push(`/stock/${stock.ticker}?from=recommendation`)}
      style={{
        background: 'var(--color-background-secondary)',
        border: '1px solid var(--color-border-secondary)',
        borderRadius: 12, padding: '14px 16px', cursor: 'pointer',
        transition: 'border-color 0.15s',
        display: 'flex', flexDirection: 'column', gap: 10,
      }}
      onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--color-accent-primary)')}
      onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--color-border-secondary)')}
    >
      {/* 머리: 로고 · 이름 · 신호 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <TickerIcon ticker={stock.ticker} size={36} market={stock.market === 'KR' ? 'kr' : 'us'} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {stock.name}
          </div>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
            {stock.ticker} · {stock.market === 'KR' ? '한국' : '미국'}
          </div>
        </div>
        <span style={{
          fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 8,
          color: meta.color, background: meta.bg, flexShrink: 0,
        }}>
          {meta.label}
        </span>
      </div>

      {/* 현재가 · RSI */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
        <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.3px' }}>
          {fmtPrice(stock.ticker, snap.close)}
        </span>
        {snap.rsi != null && (
          <span style={{ fontSize: 12, color: snap.rsi < 30 ? SIGNAL_META.buy.color : snap.rsi > 70 ? SIGNAL_META.sell.color : 'var(--color-text-secondary)' }}>
            RSI {snap.rsi.toFixed(1)}
          </span>
        )}
        {stock.fallback && (
          <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>규칙 기반</span>
        )}
      </div>

      {/* 요약 */}
      <p style={{
        fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.55,
        margin: 0, display: '-webkit-box', WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical', overflow: 'hidden',
      }}>
        {stock.strategy.summary}
      </p>

      {/* 진입 / 목표 / 손절 */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6,
        padding: '8px 10px', borderRadius: 8, background: 'var(--color-background-primary)',
      }}>
        {([
          ['진입', firstEntry ? fmtPrice(stock.ticker, firstEntry.price) : '—', 'var(--color-text-primary)'],
          ['목표', firstTarget ? fmtPrice(stock.ticker, firstTarget.price) : '—', 'var(--color-up)'],
          ['손절', fmtPrice(stock.ticker, stock.strategy.buyStrategy.stopLoss), 'var(--color-down)'],
        ] as const).map(([label, value, color]) => (
          <div key={label}>
            <div style={{ fontSize: 10, color: 'var(--color-text-secondary)', marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: 12, fontWeight: 700, color }}>{value}</div>
          </div>
        ))}
      </div>

      {/* 섹터 선정 이유 */}
      {stock.reason && (
        <p style={{ fontSize: 11, color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.45 }}>
          💡 {stock.reason}
        </p>
      )}
    </div>
  )
}

function SectorSection({ sector }: { sector: Sector }) {
  const [tab, setTab] = useState<'all' | 'US' | 'KR'>('all')

  const displayed = tab === 'all' ? sector.stocks
    : sector.stocks.filter(s => s.market === tab)

  const usCnt = sector.stocks.filter(s => s.market === 'US').length
  const krCnt = sector.stocks.filter(s => s.market === 'KR').length

  return (
    <Card
      style={{ marginBottom: 16 }}
      title={<>{sector.sectorEmoji} {sector.sectorName} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginLeft: 4 }}>{sector.stocks.length}종목</span></>}
      action={
        <SegTabs
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { key: 'all', label: `전체 ${sector.stocks.length}` },
            { key: 'US', label: `미국 ${usCnt}` },
            { key: 'KR', label: `한국 ${krCnt}` },
          ]}
        />
      }
    >
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: 12,
      }}>
        {displayed.map(stock => (
          <StockCard key={stock.id} stock={stock} />
        ))}
      </div>
    </Card>
  )
}

export default function RecommendationsPage() {
  const { data: session }     = useSession()
  const [data, setData]       = useState<RecommendationsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter]   = useState<string>('all')
  const [sectorFilter, setSectorFilter] = useState<string>('all')
  const [generating, setGenerating] = useState(false)
  const [genLog, setGenLog]   = useState<string | null>(null)

  const isAdmin = !!(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin

  function loadData() {
    setLoading(true)
    fetch('/api/recommendations')
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }

  useEffect(() => { loadData() }, [])

  async function handleGenerate() {
    setGenerating(true)
    setGenLog(null)
    try {
      const res = await fetch('/api/recommendations/generate')
      const json = await res.json()
      const last = json.log?.slice(-3).join('\n') ?? (json.error || '완료')
      setGenLog(`${json.totalDone ?? '?'}종목 처리됨 · ${json.elapsed ?? ''}\n${last}`)
      loadData()
    } catch (e: any) {
      setGenLog(`오류: ${e.message}`)
    } finally {
      setGenerating(false)
    }
  }

  const SIGNAL_FILTERS = [
    { key: 'all',        label: '전체' },
    { key: 'strong_buy', label: '강력매수' },
    { key: 'buy',        label: '매수' },
    { key: 'watch',      label: '관망' },
  ]

  const SECTOR_FILTERS = [
    { key: 'all', label: '전체' },
    ...(data?.sectors.map(s => ({ key: s.sectorId, label: `${s.sectorEmoji} ${s.sectorName}` })) ?? []),
  ]

  const filteredSectors = data?.sectors
    .filter(s => sectorFilter === 'all' || s.sectorId === sectorFilter)
    .map(s => ({
      ...s,
      stocks: filter === 'all' ? s.stocks : s.stocks.filter(st => st.signal === filter),
    })).filter(s => s.stocks.length > 0) ?? []

  const allStocks = data?.sectors.flatMap(sec => sec.stocks) ?? []
  const countOf = (sig: string) => allStocks.filter(st => st.signal === sig).length

  return (
    <AuthGuard>
      <PageShell
        maxWidth={1200}
        title="오늘의 추천 종목"
        subtitle={data?.date
          ? <>{data.date} 기준 · 섹터 ETF 성과 + Gemini AI 분석{data.generatedAt && ` · 생성 ${new Date(data.generatedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`}</>
          : '섹터 ETF 성과 + Gemini AI 분석'}
        actions={isAdmin && (
          <button
            onClick={handleGenerate}
            disabled={generating}
            style={{
              fontSize: 13, fontWeight: 600, padding: '8px 16px', borderRadius: 10, border: 'none',
              background: generating ? 'var(--color-background-secondary)' : 'var(--color-accent-primary)',
              color: generating ? 'var(--color-text-secondary)' : '#fff',
              cursor: generating ? 'not-allowed' : 'pointer',
            }}
          >
            {generating ? '생성 중…' : '이어서 생성'}
          </button>
        )}
      >
        {genLog && (
          <pre style={{
            margin: '0 0 16px', fontSize: 12, color: 'var(--color-text-secondary)',
            background: 'var(--color-background-primary)', border: '1px solid var(--color-border-tertiary)',
            borderRadius: 10, padding: '10px 14px', whiteSpace: 'pre-wrap', wordBreak: 'break-all',
          }}>
            {genLog}
          </pre>
        )}

        {/* 요약 */}
        {!loading && allStocks.length > 0 && (
          <Card style={{ marginBottom: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 16 }}>
              <Stat label="추천 종목" value={`${allStocks.length}개`} sub={`${data?.sectors.length ?? 0}개 섹터`} />
              <Stat label="강력매수" value={`${countOf('strong_buy')}개`} color={SIGNAL_META.strong_buy.color} />
              <Stat label="매수" value={`${countOf('buy')}개`} color={SIGNAL_META.buy.color} />
              <Stat label="관망" value={`${countOf('watch')}개`} color={SIGNAL_META.watch.color} />
            </div>
          </Card>
        )}

        {/* 필터 */}
        <Card padding="14px 16px" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {SECTOR_FILTERS.length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', width: 36 }}>섹터</span>
                <SegTabs size="sm" value={sectorFilter} onChange={setSectorFilter} options={SECTOR_FILTERS} />
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', width: 36 }}>신호</span>
              <SegTabs size="sm" value={filter} onChange={setFilter} options={SIGNAL_FILTERS} />
            </div>
          </div>
        </Card>

        {/* 로딩 */}
        {loading && (
          <Card style={{ textAlign: 'center', padding: '60px 0', color: 'var(--color-text-secondary)' }}>
            데이터 로딩 중…
          </Card>
        )}

        {/* 데이터 없음 */}
        {!loading && (data?.empty || !data?.sectors?.length) && (
          <Card style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--color-text-secondary)' }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>📊</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8, color: 'var(--color-text-primary)' }}>오늘의 추천 데이터가 없습니다</div>
            <div style={{ fontSize: 12 }}>매일 새벽 자동으로 업데이트됩니다.</div>
          </Card>
        )}

        {/* 섹터별 목록 */}
        {!loading && filteredSectors.map(sector => (
          <SectorSection key={sector.sectorId} sector={sector} />
        ))}

        {/* 필터 결과 없음 */}
        {!loading && data && !data.empty && filteredSectors.length === 0 && (filter !== 'all' || sectorFilter !== 'all') && (
          <Card style={{ textAlign: 'center', padding: '40px 0', color: 'var(--color-text-secondary)', fontSize: 13 }}>
            {[
              sectorFilter !== 'all' && SECTOR_FILTERS.find(f => f.key === sectorFilter)?.label,
              filter !== 'all' && SIGNAL_FILTERS.find(f => f.key === filter)?.label,
            ].filter(Boolean).join(' · ')} 종목이 없습니다.
          </Card>
        )}
      </PageShell>
    </AuthGuard>
  )
}
