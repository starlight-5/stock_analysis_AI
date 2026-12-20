'use client'
/**
 * 오늘 (첫 화면)
 *
 * 위에서 아래로 읽는 한 열:
 *   1. 오늘 확인할 일 — 손절선 근접·목표 도달 포지션, 새 추천을 문장으로
 *   2. 시장 — 지수 네 개 띠 + 한 줄 요약 (강한 섹터 포함)
 *   3. 내 포지션 — 손절 ~ 목표 사이 지금 가격 위치
 *   4. 관심종목 — 다섯 칸 띠, '편집'으로 빼기
 *
 * 시세는 useRefreshTick 공용 5분 tick 에 맞춰 함께 갱신된다.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import AuthGuard from '@/components/AuthGuard'
import { PageShell, SectionHead, Sheet, Btn, rowLine, upDown, signed, fmtPrice } from '@/components/ui'
import { TrailAxis } from '@/components/PriceLines'
import { usePositions, fillStateOf, pctChange } from '@/hooks/usePositions'
import { useMarketData } from '@/hooks/useMarketData'
import { useMarketStatus } from '@/hooks/useMarketStatus'
import { useTrendingSectors } from '@/hooks/useTrendingSectors'
import { useWatchlist } from '@/hooks/useWatchlist'
import { useWatchlistData } from '@/hooks/useWatchlistData'
import { useRankings } from '@/hooks/useRankings'
import RankingTable from '@/components/RankingTable'
import type { MarketData, MarketTab, SortMode } from '@/types/market'

const COUNT_WORD = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']
const NEAR_STOP = 3

interface Todo { key: string; tone: 'up' | 'ok' | 'info'; mark: string; title: string; detail: string; action: string; href: string }

const TAPE = [
  { symbol: '^IXIC', label: 'NASDAQ', fmt: (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
  { symbol: '^GSPC', label: 'S&P 500', fmt: (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
  { symbol: '^VIX', label: 'VIX', fmt: (v: number) => v.toFixed(2) },
  { symbol: 'USDKRW=X', label: 'USD/KRW', fmt: (v: number) => `${v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원` },
]

function marketSentence(m: MarketData | null): string | null {
  const ndx = m?.['^IXIC'], spx = m?.['^GSPC'], vix = m?.['^VIX']
  if (!ndx || !spx || !vix) return null
  const dir = Math.sign(ndx.changePct) === Math.sign(spx.changePct)
    ? (ndx.changePct >= 0 ? '주요 지수가 함께 올랐고' : '주요 지수가 함께 내렸고')
    : '나스닥과 S&P 500 방향이 엇갈렸고'
  const v = vix.price
  const vixText = v < 15 ? `VIX는 ${v.toFixed(1)}로 안정적입니다` : v < 20 ? `VIX는 ${v.toFixed(1)}로 보통 수준입니다` : v < 25 ? `VIX가 ${v.toFixed(1)}로 높아져 주의가 필요합니다` : `VIX가 ${v.toFixed(1)}로 변동성이 큽니다`
  return `${dir} ${vixText}.`
}

function kickerText(krOpen: boolean, usOpen: boolean) {
  const d = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Seoul' })
  const st = usOpen ? '미국장 개장 중' : krOpen ? '국내장 개장 중' : '장 마감'
  return `${d}, ${st}`
}

export default function HomePage() {
  const router = useRouter()
  const { positions, prices, loaded } = usePositions()
  const market = useMarketData()
  const { krOpen, usOpen } = useMarketStatus()
  const sectors = useTrendingSectors()
  const { watchlist, watchedSet, add: addWatch, remove, loading: wlLoading } = useWatchlist()
  // 전체 종목(거래대금·거래량 순위)
  const [marketTab, setMarketTab] = useState<MarketTab>('us')
  const [sortMode, setSortMode] = useState<SortMode>('dollar')
  const { rankings, error: rankError, loading: rankLoading, refreshing: rankRefreshing, lastUpdated: rankUpdated } = useRankings(marketTab)
  const sortedRank = useMemo(() => rankings
    ? [...rankings].sort((a, b) => sortMode === 'dollar' ? b.dollarVolume - a.dollarVolume : b.volume - a.volume)
    : null, [rankings, sortMode])
  const wlTickers = useMemo(() => watchlist.map(w => w.ticker), [watchlist])
  const { quotes } = useWatchlistData(wlTickers)
  const [editWl, setEditWl] = useState(false)
  const [recs, setRecs] = useState<{ count: number; top: string | null } | null>(null)

  useEffect(() => {
    fetch('/api/recommendations')
      .then(r => r.json())
      .then((d: { empty?: boolean; sectors?: { sectorName: string; stocks: { signal: string }[] }[] }) => {
        const secs = d?.sectors ?? []
        const count = secs.reduce((s, x) => s + x.stocks.length, 0)
        const best = [...secs].sort((a, b) =>
          b.stocks.filter(s => s.signal === 'strong_buy').length - a.stocks.filter(s => s.signal === 'strong_buy').length)[0]
        setRecs({ count: d?.empty ? 0 : count, top: best?.sectorName ?? null })
      })
      .catch(() => setRecs({ count: 0, top: null }))
  }, [])

  const active = positions.filter(p => p.status === 'active')
  const rows = active.map(pos => {
    const cur = prices[pos.ticker]?.price ?? null
    const st = fillStateOf(pos, cur)
    return { pos, cur, ...st, ret: cur != null && st.avgEntry != null ? pctChange(st.avgEntry, cur) : null }
  })
  const priced = rows.filter(r => r.ret != null)
  const avgRet = priced.length ? priced.reduce((s, r) => s + (r.ret as number), 0) / priced.length : null

  const todos: Todo[] = []
  for (const r of rows) {
    if (r.cur == null) continue
    const f = (v: number) => fmtPrice(r.pos.ticker, v)
    const toStop = pctChange(r.pos.stopLoss, r.cur)
    if (toStop < NEAR_STOP) {
      todos.push({
        key: `stop-${r.pos.id}`, tone: 'up', mark: '!',
        title: toStop <= 0 ? `${r.pos.ticker}이 손절선 아래로 내려왔습니다` : `${r.pos.ticker}이 손절선까지 ${toStop.toFixed(1)}% 남았습니다`,
        detail: `손절 ${f(r.pos.stopLoss)}, 지금 ${f(r.cur)}.`,
        action: '포지션 보기', href: '/positions',
      })
    }
    const t1 = r.pos.targets[0]?.price
    if (t1 != null && r.cur >= t1) {
      todos.push({
        key: `tgt-${r.pos.id}`, tone: 'ok', mark: '✓',
        title: `${r.pos.ticker}이 1차 목표가에 닿았습니다`,
        detail: `1차 목표 ${f(t1)}, 지금 ${f(r.cur)}. 계획한 비중만큼 매도할 때입니다.`,
        action: '계획 보기', href: `/stock/${r.pos.ticker}?from=position`,
      })
    }
  }
  if (recs && recs.count > 0) {
    todos.push({
      key: 'recs', tone: 'info', mark: String(recs.count),
      title: `오늘의 추천 ${recs.count}종목이 나왔습니다`,
      detail: recs.top ? `${recs.top} 섹터에 강력매수 신호가 가장 많습니다.` : '섹터별로 진입가·목표가·손절가를 확인하세요.',
      action: '추천 보기', href: '/recommendations',
    })
  }

  const ready = loaded && recs != null
  let title: ReactNode = '오늘 확인할 일을 모으는 중입니다.'
  if (ready) title = todos.length
    ? `오늘 확인할 일이 ${COUNT_WORD[todos.length] ?? todos.length} 가지 있습니다.`
    : '오늘 따로 확인할 일은 없습니다.'

  const toneStyle: Record<Todo['tone'], { bg: string; fg: string }> = {
    up: { bg: 'rgba(242,84,91,.15)', fg: 'var(--color-up)' },
    ok: { bg: 'rgba(63,182,139,.15)', fg: 'var(--color-ok)' },
    info: { bg: 'var(--color-select)', fg: 'var(--color-accent-light)' },
  }
  const sentence = marketSentence(market)
  const hotSectors = sectors?.sectors?.slice(0, 3).map(s => s.sectorName) ?? []

  return (
    <AuthGuard>
      <PageShell kicker={kickerText(krOpen, usOpen)} title={title}>
        {todos.length > 0 && (
          <Sheet>
            {todos.map((t, i) => (
              <div key={t.key} style={{
                display: 'grid', gridTemplateColumns: '28px 1fr auto', gap: 14, alignItems: 'center',
                padding: '14px 18px', ...(i < todos.length - 1 ? rowLine : {}),
              }}>
                <span className="bf-num" style={{
                  width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center',
                  fontSize: 13, fontWeight: 700, background: toneStyle[t.tone].bg, color: toneStyle[t.tone].fg,
                }}>{t.mark}</span>
                <div style={{ minWidth: 0 }}>
                  <b style={{ fontWeight: 600 }}>{t.title}</b>
                  <p className="bf-num" style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)' }}>{t.detail}</p>
                </div>
                <Btn variant={t.tone === 'info' ? 'primary' : 'line'} onClick={() => router.push(t.href)}>{t.action}</Btn>
              </div>
            ))}
          </Sheet>
        )}

        <SectionHead title="시장" aside="5분마다 갱신" style={todos.length ? undefined : { marginTop: 0 }} />
        <Sheet>
          <div className="bf-num" style={{ display: 'flex', overflowX: 'auto' }}>
            {TAPE.map((m, i) => {
              const q = market?.[m.symbol]
              return (
                <div key={m.symbol} style={{ flex: 1, minWidth: 140, padding: '12px 18px', borderRight: i < TAPE.length - 1 ? '1px solid var(--color-border-secondary)' : 0 }}>
                  <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{m.label}</span>
                  <b style={{ display: 'block', fontSize: 16, fontWeight: 600 }}>{q ? m.fmt(q.price) : '—'}</b>
                  <small style={{ fontSize: 12, color: q ? upDown(q.changePct) : 'var(--color-text-secondary)' }}>{q ? `${signed(q.changePct)}%` : ' '}</small>
                </div>
              )
            })}
          </div>
          {(sentence || hotSectors.length > 0) && (
            <p style={{ margin: 0, padding: '14px 18px', borderTop: '1px solid var(--color-border-secondary)', fontSize: 14, lineHeight: 1.7, color: 'var(--color-text-sub)' }}>
              {sentence}{' '}
              {hotSectors.length > 0 && <>지금 강한 섹터는 {hotSectors.map((s, i) => <span key={s}><b style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{s}</b>{i < hotSectors.length - 1 ? ', ' : ''}</span>)} 순입니다.</>}
            </p>
          )}
        </Sheet>

        <SectionHead
          title="내 포지션"
          aside={avgRet != null ? <>평균 <span style={{ color: upDown(avgRet) }}>{signed(avgRet, 1)}%</span></> : undefined}
        />
        <Sheet>
          {active.length === 0 ? (
            <div style={{ padding: '24px 18px', fontSize: 14, color: 'var(--color-text-secondary)' }}>
              {loaded ? '진행 중인 포지션이 없습니다. 종목 화면에서 계획을 등록하면 여기서 따라갑니다.' : '불러오는 중…'}
            </div>
          ) : rows.map(({ pos, cur, avgEntry, ret }, i) => (
            <button
              key={pos.id}
              className="bf-trail bf-row"
              onClick={() => router.push(`/stock/${pos.ticker}?from=position`)}
              style={{
                width: '100%', padding: '14px 18px', background: 'none', border: 'none', cursor: 'pointer',
                color: 'inherit', textAlign: 'left', ...(i < rows.length - 1 ? rowLine : {}),
              }}
            >
              <span style={{ minWidth: 0 }}>
                <b style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{pos.ticker}</b>
                <small style={{ display: 'block', fontSize: 12, color: 'var(--color-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pos.name}</small>
              </span>
              <span className="bf-trail-axis"><TrailAxis stopLoss={pos.stopLoss} avgEntry={avgEntry} target={pos.targets[0]?.price ?? null} current={cur} /></span>
              <span className="bf-num" style={{ textAlign: 'right' }}>
                <b style={{ display: 'block', fontSize: 15, fontWeight: 600, color: ret != null ? upDown(ret) : 'var(--color-text-secondary)' }}>{ret != null ? `${signed(ret)}%` : '—'}</b>
                <small style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{cur != null ? fmtPrice(pos.ticker, cur) : '—'}</small>
              </span>
            </button>
          ))}
        </Sheet>

        <SectionHead
          title="관심종목"
          aside={watchlist.some(w => !w.id.startsWith('default-')) && (
            <button onClick={() => setEditWl(v => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)', fontSize: 13 }}>
              {editWl ? '완료' : '편집'}
            </button>
          )}
        />
        <Sheet>
          {wlLoading ? (
            <div style={{ padding: '24px 18px', fontSize: 14, color: 'var(--color-text-secondary)' }}>불러오는 중…</div>
          ) : (
            <div className="bf-wl">
              {watchlist.map(w => {
                const q = quotes[w.ticker]
                return (
                  <div key={w.ticker} style={{ position: 'relative', borderRight: '1px solid var(--color-border-tertiary)', borderBottom: '1px solid var(--color-border-tertiary)', marginBottom: -1 }}>
                    <button
                      className="bf-row"
                      onClick={() => router.push(`/stock/${w.ticker}`)}
                      style={{ display: 'block', width: '100%', padding: '14px 16px', background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', textAlign: 'left' }}
                    >
                      <b style={{ display: 'block', fontWeight: 600 }}>{w.ticker}</b>
                      <small style={{ display: 'block', fontSize: 12, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.name}</small>
                      <span className="bf-num" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 13 }}>
                        <span>{q ? fmtPrice(w.ticker, q.price) : '—'}</span>
                        <span style={{ fontWeight: 600, color: q ? upDown(q.changePct) : 'var(--color-text-secondary)' }}>{q ? `${signed(q.changePct)}%` : ''}</span>
                      </span>
                    </button>
                    {editWl && !w.id.startsWith('default-') && (
                      <button
                        onClick={() => remove(w.ticker)}
                        aria-label={`${w.ticker} 관심종목에서 빼기`}
                        style={{ position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 6, border: '1px solid var(--color-border-secondary)', background: 'var(--color-background-secondary)', color: 'var(--color-text-secondary)', cursor: 'pointer', fontSize: 12 }}
                      >✕</button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </Sheet>
        <p style={{ margin: '10px 2px 0', fontSize: 12, color: 'var(--color-text-faint)' }}>
          관심종목은 아래 전체 종목에서 ♡를 눌러 더합니다.
        </p>

        <SectionHead title="전체 종목" aside="거래대금 또는 거래량 순, 누르면 종목 화면" />
        <RankingTable
          sorted={sortedRank}
          loading={rankLoading}
          error={rankError}
          refreshing={rankRefreshing}
          lastUpdated={rankUpdated}
          marketTab={marketTab}
          setMarketTab={setMarketTab}
          sortMode={sortMode}
          setSortMode={setSortMode}
          watchedSet={watchedSet}
          addToWatchlist={addWatch}
          navigate={(path: string) => router.push(path)}
        />
      </PageShell>
    </AuthGuard>
  )
}
