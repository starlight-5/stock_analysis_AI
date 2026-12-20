'use client'

import { useEffect, useState, useCallback, memo } from 'react'
import TickerIcon from '@/components/TickerIcon'
import { PageShell, Card, Stat, upDown, signed } from '@/components/ui'
import { useRouter } from 'next/navigation'
import AuthGuard from '@/components/AuthGuard'
import PriceSpectrumBar from '@/components/PriceSpectrumBar'
import type { Position } from '@/types/stock'
import { avgFilledEntry, filledRatio, lowSinceRegistration, normalizeRatios } from '@/lib/positionMath'
import type { PriceData, ExtInfo } from '@/types/price'
import { useRefreshTick } from '@/hooks/useRefreshTick'

// ─── 유틸 ────────────────────────────────────────────────────────
const IS_KR = (t: string) => /^\d{6}$/.test(t)
const fmtCur = (ticker: string, p: number) =>
  IS_KR(ticker)
    ? `${p.toLocaleString('ko-KR')}원`
    : `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const diffPct = (cur: number, target: number) => ((target - cur) / cur) * 100
/**
 * 체결 기준 진입 상태. 등록 이후 최저가(일봉 최저가와 현재가 중 낮은 값)가 닿은 차수만 체결로 본다.
 * 평균 진입가 = 체결된 차수만의 비중 가중 평균 (아직 체결 없음 → null).
 * 비중 합이 100이 아닌 기존 데이터도 화면에서는 100으로 맞춰 보여준다.
 */
const fillStateOf = (pos: Position, cur: number | null) => {
  const entries = normalizeRatios(pos.entries)
  const low = lowSinceRegistration(pos.barLowSinceEntry, cur)
  return { entries, low, avgEntry: avgFilledEntry(entries, low), filledPct: filledRatio(entries, low) }
}

const SIGNAL_META: Record<string, { label: string; color: string; bg: string }> = {
  strong_buy:  { label: '강력매수', color: '#34D399', bg: 'rgba(52,211,153,0.16)' },
  buy:         { label: '매수',     color: '#86EFAC', bg: 'rgba(134,239,172,0.12)' },
  watch:       { label: '관망',     color: '#FBBF24', bg: 'rgba(251,191,36,0.12)' },
  sell:        { label: '매도',     color: '#F87171', bg: 'rgba(248,113,113,0.12)' },
  strong_sell: { label: '강력매도', color: '#EF4444', bg: 'rgba(239,68,68,0.16)' },
}

// ─── 훅 ──────────────────────────────────────────────────────────
function usePositions() {
  const [positions, setPositions] = useState<Position[]>([])
  const [prices,    setPrices]    = useState<Record<string, PriceData | null>>({})
  const tick = useRefreshTick()

  const load = useCallback(async () => {
    try {
      const r    = await fetch('/api/positions?withFills=1', { cache: 'no-store' })
      const data = await r.json()
      if (Array.isArray(data)) setPositions(data)
    } catch {}
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const active = positions.filter(p => p.status === 'active')
    if (!active.length) return
    const tickers = active.map(p => p.ticker).join(',')
    const doFetch = async () => {
      try {
        const r    = await fetch(`/api/prices?tickers=${tickers}`)
        const data = await r.json()
        setPrices(data)
      } catch {}
    }
    doFetch()
  }, [positions, tick])

  const close = useCallback(async (id: string) => {
    await fetch(`/api/positions?id=${id}`, { method: 'DELETE' })
    setPositions(prev => prev.map(p => p.id === id ? { ...p, status: 'closed' as const } : p))
  }, [])

  return { positions, prices, close, reload: load }
}

// ─── 포지션 카드 ──────────────────────────────────────────────────
const PositionCard = memo(function PositionCard({
  pos, cur, ext, navigate, onClose,
}: {
  pos: Position
  cur: number | null
  ext: ExtInfo | null
  navigate: (path: string) => void
  onClose: (id: string) => void
}) {
  const isKR     = IS_KR(pos.ticker)
  const meta     = SIGNAL_META[pos.signal] ?? SIGNAL_META.watch
  const { entries, low, avgEntry, filledPct } = fillStateOf(pos, cur)
  const retPct   = cur != null && avgEntry != null ? diffPct(avgEntry, cur) : null

  const elapsed  = Math.max(0, Math.floor((Date.now() - new Date(pos.registeredAt).getTime()) / 86400000))
  const elapsedW = elapsed / 7
  const holdingBarPct = pos.holding ? Math.min(100, (elapsedW / pos.holding.maxWeeks) * 100) : 0
  const [holdingBarWidth, setHoldingBarWidth] = useState(0)
  useEffect(() => {
    const id = requestAnimationFrame(() => setHoldingBarWidth(holdingBarPct))
    return () => cancelAnimationFrame(id)
  }, [holdingBarPct])

  const sectionTitle: React.CSSProperties = {
    fontSize: 10, color: 'var(--color-text-secondary)', fontWeight: 600,
    letterSpacing: '0.05em', marginBottom: 8, textTransform: 'uppercase',
    paddingBottom: 5, borderBottom: '0.5px solid var(--color-border-tertiary)',
  }

  return (
    <div style={{
      background: 'var(--color-background-primary)',
      border: '1px solid var(--color-border-tertiary)',
      borderRadius: 14, padding: '16px',
    }}>
      {/* ── 헤더 ── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => navigate(`/stock/${pos.ticker}?from=position`)}
              style={{ fontSize: 15, fontWeight: 700, background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--color-text-primary)' }}
            >
              {pos.ticker}
            </button>
            <span style={{
              fontSize: 11, padding: '2px 8px', borderRadius: 10,
              background: meta.bg, color: meta.color,
            }}>{meta.label}</span>
            {retPct != null && (
              <span style={{ fontSize: 13, fontWeight: 700, color: retPct >= 0 ? 'var(--color-up)' : 'var(--color-down)' }}>
                {retPct >= 0 ? '+' : ''}{retPct.toFixed(1)}%
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 3 }}>
            {pos.name} · {new Date(pos.registeredAt).toLocaleDateString('ko-KR')} 등록
          </div>
        </div>
        <button
          onClick={() => onClose(pos.id)}
          style={{
            fontSize: 11, padding: '3px 10px', borderRadius: 8,
            border: '1px solid var(--color-border-secondary)',
            background: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer',
          }}
        >
          종료
        </button>
      </div>

      {/* ── AI 요약 ── */}
      {pos.summary && (
        <p style={{
          fontSize: 12, lineHeight: 1.6, color: 'var(--color-text-secondary)',
          margin: '0 0 12px',
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}>
          {pos.summary}
        </p>
      )}

      {/* ── 현재가 ── */}
      <div style={{ marginBottom: 12 }}>
        <span style={{ fontSize: 20, fontWeight: 700 }}>
          {cur != null ? fmtCur(pos.ticker, cur) : '—'}
        </span>
        {ext && (
          <span style={{ marginLeft: 8, fontSize: 11, color: ext.change >= 0 ? 'var(--color-up)' : 'var(--color-down)' }}>
            {ext.type === 'pre' ? '장전' : '시간외'} {fmtCur(pos.ticker, ext.price)}{' '}
            {ext.changePct >= 0 ? '+' : ''}{ext.changePct.toFixed(2)}%
          </span>
        )}
      </div>

      {/* ── 가격 스펙트럼 바 ── */}
      {cur != null && (
        <PriceSpectrumBar
          stopLoss={pos.stopLoss}
          entries={entries}
          avgEntry={avgEntry}
          currentPrice={cur}
          targets={pos.targets}
          isKR={isKR}
        />
      )}

      {/* ── 매수 ── */}
      <div style={{ marginBottom: 12 }}>
        <div style={sectionTitle}>
          매수 {pos.entryType === 'split' ? '분할' : '일괄'}
          <span style={{ marginLeft: 6, textTransform: 'none', letterSpacing: 0 }}>
            · {filledPct > 0 ? `체결 ${filledPct}%${avgEntry != null ? ` · 평균 ${fmtCur(pos.ticker, avgEntry)}` : ''}` : '아직 체결 없음'}
          </span>
        </div>
        {entries.map((e, i) => {
          const dist    = cur != null ? diffPct(cur, e.price) : null
          const entered = low != null && low <= e.price
          return (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 0', borderBottom: '0.5px solid var(--color-border-tertiary)',
            }}>
              <div style={{ width: 3, height: 30, borderRadius: 2, background: 'var(--color-positive-dark)', flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--color-text-secondary)', flex: 1 }}>
                  {pos.entryType === 'split' ? `${i + 1}차` : '진입가'}
                  {pos.entryType === 'split' && (
                    <span style={{ marginLeft: 4, fontSize: 10, color: 'var(--color-text-secondary)' }}>{e.ratio}%</span>
                  )}
                </span>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  {fmtCur(pos.ticker, e.price)}
                </span>
                {dist != null && (
                  <span style={{
                    fontSize: 10, padding: '2px 7px', borderRadius: 8, fontWeight: 700, whiteSpace: 'nowrap',
                    background: entered ? '#1D9E7520' : 'var(--color-background-secondary)',
                    color:      entered ? 'var(--color-positive-dark)'   : 'var(--color-text-secondary)',
                    border: `0.5px solid ${entered ? '#1D9E7540' : 'var(--color-border-secondary)'}`,
                  }}>
                    {entered ? '✓ 체결' : `대기 ${dist > 0 ? '+' : ''}${dist.toFixed(1)}%`}
                  </span>
                )}
              </div>
            </div>
          )
        })}

        {/* 손절 콜아웃 */}
        <div style={{
          padding: '9px 12px', borderRadius: 8, marginTop: 8,
          background: '#E24B4A08', border: '0.5px solid #E24B4A40',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-negative-dark)' }}>🛑 손절선</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-negative-dark)' }}>
                {fmtCur(pos.ticker, pos.stopLoss)}
              </span>
              {cur != null && (
                <span style={{ fontSize: 11, color: '#E24B4A99' }}>
                  {diffPct(cur, pos.stopLoss).toFixed(1)}%
                </span>
              )}
            </div>
          </div>
          {pos.stopLossReason && (
            <div style={{ fontSize: 10, color: '#E24B4A80', lineHeight: 1.4, marginTop: 3 }}>
              {pos.stopLossReason}
            </div>
          )}
        </div>
      </div>

      {/* ── 매도 목표 ── */}
      <div style={{ marginBottom: 12 }}>
        <div style={sectionTitle}>매도 목표</div>
        {pos.targets.map((t, i) => {
          const pct     = cur != null ? diffPct(cur, t.price) : 0
          const reached = cur != null && pct <= 0
          return (
            <div key={i} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                <div style={{ width: 3, height: 24, borderRadius: 2, background: 'var(--color-caution)', flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: 'var(--color-text-secondary)', flex: 1 }}>{i + 1}차 목표</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  {fmtCur(pos.ticker, t.price)}
                </span>
                <span style={{
                  fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap',
                  color: reached ? 'var(--color-positive-dark)' : 'var(--color-text-secondary)',
                }}>
                  {reached ? '✓ 달성' : cur != null ? `+${pct.toFixed(1)}% 남음` : ''}
                </span>
              </div>
              <div style={{ height: 3, borderRadius: 2, background: 'var(--color-background-secondary)', overflow: 'hidden', marginLeft: 13 }}>
                <div style={{
                  height: '100%', borderRadius: 2,
                  background: reached ? 'var(--color-positive-dark)' : 'var(--color-caution)',
                  width: `${Math.min(100, Math.max(0, 100 - pct))}%`,
                  transition: 'width .4s',
                }} />
              </div>
            </div>
          )
        })}
      </div>

      {/* ── 보유 기간 가이드 ── */}
      {pos.holding && (() => {
        const { minWeeks, targetWeeks, maxWeeks } = pos.holding

        const status =
          elapsedW > maxWeeks    ? 'over'   :
          elapsedW > targetWeeks ? 'review' :
          elapsedW >= minWeeks   ? 'normal' : 'watch'

        const statusLabel: Record<string, string> = {
          watch: '관찰 중', normal: '정상', review: '재검토 필요', over: '기간 초과',
        }
        const statusColor: Record<string, string> = {
          watch: 'var(--color-text-secondary)', normal: 'var(--color-positive-dark)', review: 'var(--color-caution)', over: 'var(--color-negative-dark)',
        }
        const barColor = statusColor[status]

        return (
          <div style={{ borderTop: '0.5px solid var(--color-border-tertiary)', paddingTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 10, color: 'var(--color-text-secondary)', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                보유 기간 가이드
              </span>
              <span style={{ fontSize: 11, color: barColor, fontWeight: 600 }}>
                {elapsed}일 경과 · {statusLabel[status]}
              </span>
            </div>

            <div style={{ position: 'relative', height: 4, borderRadius: 2, background: 'var(--color-background-secondary)', marginBottom: 6 }}>
              <div style={{ height: '100%', borderRadius: 2, background: barColor, width: `${holdingBarWidth}%`, transition: 'width 0.6s ease' }} />
              <div style={{ position: 'absolute', top: -2, left: `${(minWeeks / maxWeeks) * 100}%`, width: 1, height: 8, background: 'var(--color-border-primary)' }} />
              <div style={{ position: 'absolute', top: -2, left: `${(targetWeeks / maxWeeks) * 100}%`, width: 1, height: 8, background: 'var(--color-info-text)' }} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--color-text-secondary)', marginBottom: 8 }}>
              <span>최소 {minWeeks}주</span>
              <span style={{ color: 'var(--color-info-text)' }}>권장 {targetWeeks}주</span>
              <span>최대 {maxWeeks}주</span>
            </div>

            <div style={{ fontSize: 10, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
              <div>🛑 {pos.holding.stopCondition}</div>
              <div>🔄 {pos.holding.reviewCondition}</div>
            </div>
          </div>
        )
      })()}
    </div>
  )
})

// ─── 페이지 ───────────────────────────────────────────────────────
const TABLE_COLS = 'minmax(180px, 1.6fr) repeat(5, minmax(90px, 1fr))'

export default function PositionsPage() {
  const router   = useRouter()
  const navigate = useCallback((path: string) => router.push(path), [router])
  const { positions, prices, close: closePosition } = usePositions()
  const [showClosed, setShowClosed] = useState(false)

  const active = positions.filter(p => p.status === 'active')
  const closed = positions.filter(p => p.status === 'closed')

  // 요약: 현재가를 받은 활성 포지션 기준
  const rows = active.map(pos => {
    const cur = prices[pos.ticker]?.price ?? null
    const { avgEntry } = fillStateOf(pos, cur)
    const ret = cur != null && avgEntry != null ? diffPct(avgEntry, cur) : null
    const toStop = cur != null ? diffPct(cur, pos.stopLoss) : null
    return { pos, cur, avgEntry, ret, toStop }
  })
  const priced = rows.filter(r => r.ret != null)
  const avgRet = priced.length ? priced.reduce((s, r) => s + (r.ret as number), 0) / priced.length : null
  const winners = priced.filter(r => (r.ret as number) >= 0).length
  const nearStop = rows.filter(r => r.toStop != null && r.toStop > -3).length

  const headCell: React.CSSProperties = { fontSize: 12, color: 'var(--color-text-secondary)', textAlign: 'right' }
  const cell: React.CSSProperties = { fontSize: 13, fontWeight: 600, textAlign: 'right', whiteSpace: 'nowrap' }

  return (
    <AuthGuard>
      <PageShell title="내 포지션" subtitle="등록한 매매 전략을 실시간 시세로 추적합니다">
        {positions.length === 0 ? (
          <Card style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: 13 }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📌</div>
            <div style={{ marginBottom: 6, fontSize: 15, fontWeight: 600, color: 'var(--color-text-primary)' }}>등록된 포지션이 없습니다</div>
            <div style={{ fontSize: 12 }}>종목 분석 후 &quot;포지션 등록&quot; 버튼을 눌러 전략을 고정하세요</div>
          </Card>
        ) : (
          <>
            {/* ── 요약 ── */}
            <Card style={{ marginBottom: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16 }}>
                <Stat label="활성 포지션" value={`${active.length}개`} sub={`종료 ${closed.length}개`} />
                <Stat
                  label="평균 수익률"
                  value={avgRet != null ? `${signed(avgRet)}%` : '—'}
                  color={avgRet != null ? upDown(avgRet) : undefined}
                  sub={priced.length ? `체결 평균가 대비 · ${priced.length}종목` : '체결된 포지션 없음'}
                />
                <Stat label="수익 / 손실" value={`${winners} / ${priced.length - winners}`} sub="종목 수" />
                <Stat
                  label="손절선 근접"
                  value={`${nearStop}개`}
                  color={nearStop ? 'var(--color-caution)' : undefined}
                  sub="손절가까지 3% 이내"
                />
              </div>
            </Card>

            {/* ── 보유 포지션 표 ── */}
            {active.length > 0 && (
              <Card title={`보유 포지션 (${active.length})`} action="행을 누르면 종목 분석으로 이동" padding="18px 0 6px" style={{ marginBottom: 16 }}>
                <div style={{ overflowX: 'auto' }}>
                  <div style={{ minWidth: 720 }}>
                    <div style={{
                      display: 'grid', gridTemplateColumns: TABLE_COLS, gap: 12,
                      padding: '0 20px 10px', borderBottom: '1px solid var(--color-border-tertiary)',
                    }}>
                      <span style={{ ...headCell, textAlign: 'left' }}>종목</span>
                      <span style={headCell}>평균 진입가</span>
                      <span style={headCell}>현재가</span>
                      <span style={headCell}>수익률</span>
                      <span style={headCell}>손절가</span>
                      <span style={headCell}>1차 목표</span>
                    </div>
                    {rows.map(({ pos, cur, avgEntry, ret, toStop }) => (
                      <button
                        key={pos.id}
                        onClick={() => navigate(`/stock/${pos.ticker}?from=position`)}
                        style={{
                          display: 'grid', gridTemplateColumns: TABLE_COLS, gap: 12, alignItems: 'center',
                          width: '100%', padding: '12px 20px', background: 'none', border: 'none',
                          borderBottom: '1px solid var(--color-border-tertiary)', cursor: 'pointer',
                          color: 'var(--color-text-primary)', textAlign: 'left',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--color-background-secondary)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <TickerIcon ticker={pos.ticker} size={32} market={IS_KR(pos.ticker) ? 'kr' : 'us'} />
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: 'block', fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pos.name}</span>
                            <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{pos.ticker}</span>
                          </span>
                        </span>
                        <span style={cell}>{avgEntry != null ? fmtCur(pos.ticker, avgEntry) : '미체결'}</span>
                        <span style={cell}>{cur != null ? fmtCur(pos.ticker, cur) : '—'}</span>
                        <span style={{ ...cell, color: ret != null ? upDown(ret) : 'var(--color-text-secondary)' }}>
                          {ret != null ? `${signed(ret)}%` : '—'}
                        </span>
                        <span style={cell}>
                          {fmtCur(pos.ticker, pos.stopLoss)}
                          {toStop != null && (
                            <span style={{ display: 'block', fontSize: 11, fontWeight: 500, color: toStop > -3 ? 'var(--color-caution)' : 'var(--color-text-secondary)' }}>
                              {signed(toStop, 1)}%
                            </span>
                          )}
                        </span>
                        <span style={cell}>{pos.targets[0] ? fmtCur(pos.ticker, pos.targets[0].price) : '—'}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </Card>
            )}

            {/* ── 포지션 상세 카드 ── */}
            {active.length > 0 && (
              <>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: '8px 0 12px' }}>포지션 상세</h2>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                  gap: 12, marginBottom: 24,
                }}>
                  {active.map(pos => (
                    <PositionCard
                      key={pos.id}
                      pos={pos}
                      cur={prices[pos.ticker]?.price ?? null}
                      ext={prices[pos.ticker]?.ext ?? null}
                      navigate={navigate}
                      onClose={closePosition}
                    />
                  ))}
                </div>
              </>
            )}

            {/* ── 종료된 포지션 (접힘) ── */}
            {closed.length > 0 && (
              <Card
                title={`종료된 포지션 (${closed.length})`}
                action={
                  <button
                    onClick={() => setShowClosed(v => !v)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-accent-light)', fontSize: 12, fontWeight: 600 }}
                  >
                    {showClosed ? '접기 ▲' : '펼치기 ▼'}
                  </button>
                }
                style={{ marginBottom: 0 }}
              >
                {showClosed && (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                    gap: 12, opacity: 0.6,
                  }}>
                    {closed.map(pos => (
                      <PositionCard
                        key={pos.id}
                        pos={pos}
                        cur={null}
                        ext={null}
                        navigate={navigate}
                        onClose={closePosition}
                      />
                    ))}
                  </div>
                )}
              </Card>
            )}
          </>
        )}
      </PageShell>
    </AuthGuard>
  )
}
