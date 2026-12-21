'use client'
/**
 * 내 포지션
 * 제목 한 문장(평균 수익률 + 손절선 근접 수) → 포지션마다 한 줄(손절 ~ 목표 사이 지금 가격 위치).
 * 줄을 누르면 분할 매수·매도 목표·손절과 보유 기간이 펼쳐진다.
 */
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import AuthGuard from '@/components/AuthGuard'
import { PageShell, Sheet, SegTabs, Btn, Pill, rowLine, upDown, signed, fmtPrice, SIGNAL_META } from '@/components/ui'
import { TrailAxis } from '@/components/PriceLines'
import { usePositions, fillStateOf, pctChange } from '@/hooks/usePositions'
import type { Position } from '@/types/stock'

const NEAR_STOP = 3 // 손절선까지 3% 이내

function fillLabel(pos: Position, filledCount: number) {
  if (pos.entries.length <= 1) return filledCount ? '체결' : '아직 체결 없음'
  if (filledCount === 0) return '아직 체결 없음'
  if (filledCount >= pos.entries.length) return '전량 체결'
  return `${filledCount}/${pos.entries.length} 체결`
}

function Detail({ pos, cur, onClose, onOpen }: Readonly<{
  pos: Position; cur: number | null; onClose: () => void; onOpen: () => void
}>) {
  const { entries, low } = fillStateOf(pos, cur)
  const f = (v: number) => fmtPrice(pos.ticker, v)
  const elapsed = Math.max(0, Math.floor((Date.now() - new Date(pos.registeredAt).getTime()) / 86400000))
  const li: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0', fontSize: 13, color: 'var(--color-text-sub)' }
  const h4: React.CSSProperties = { margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)' }
  return (
    <div style={{ background: 'var(--color-background-tertiary)', borderTop: '1px solid var(--color-border-tertiary)' }}>
      {pos.summary && <p style={{ margin: 0, padding: '14px 18px 0', fontSize: 13, lineHeight: 1.6, color: 'var(--color-text-sub)' }}>{pos.summary}</p>}
      <div className="bf-cols3">
        <div style={{ padding: '14px 18px' }}>
          <h4 style={h4}>분할 매수</h4>
          {entries.map((e, i) => {
            const filled = low != null && low <= e.price
            return (
              <div key={i} style={li}>
                <span>{entries.length > 1 ? `${i + 1}차 ${e.ratio}%` : '진입가'}</span>
                <span className="bf-num">
                  <b style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{f(e.price)}</b>{' '}
                  <small style={{ color: filled ? 'var(--color-ok)' : 'var(--color-text-secondary)' }}>
                    {filled ? '체결' : cur != null ? `${signed(pctChange(cur, e.price), 1)}%` : ''}
                  </small>
                </span>
              </div>
            )
          })}
        </div>
        <div style={{ padding: '14px 18px' }}>
          <h4 style={h4}>매도</h4>
          {pos.targets.map((t, i) => {
            const reached = cur != null && cur >= t.price
            return (
              <div key={i} style={li}>
                <span>{i + 1}차 목표</span>
                <span className="bf-num">
                  <b style={{ color: 'var(--color-up)', fontWeight: 600 }}>{f(t.price)}</b>{' '}
                  <small style={{ color: reached ? 'var(--color-ok)' : 'var(--color-text-secondary)' }}>
                    {reached ? '달성' : cur != null ? `${signed(pctChange(cur, t.price), 1)}%` : ''}
                  </small>
                </span>
              </div>
            )
          })}
          <div style={li}>
            <span>손절</span>
            <span className="bf-num">
              <b style={{ color: 'var(--color-down)', fontWeight: 600 }}>{f(pos.stopLoss)}</b>{' '}
              {cur != null && <small style={{ color: 'var(--color-text-secondary)' }}>{signed(pctChange(cur, pos.stopLoss), 1)}%</small>}
            </span>
          </div>
        </div>
        <div style={{ padding: '14px 18px', fontSize: 13, color: 'var(--color-text-sub)', lineHeight: 1.6 }}>
          <h4 style={h4}>보유 기간</h4>
          {pos.holding ? (
            <>
              <div>{elapsed}일째, 권장 {pos.holding.targetWeeks}주 (최대 {pos.holding.maxWeeks}주)</div>
              <div style={{ color: 'var(--color-text-secondary)', fontSize: 12, marginTop: 4 }}>손절 조건: {pos.holding.stopCondition}</div>
              <div style={{ color: 'var(--color-text-secondary)', fontSize: 12 }}>재검토 조건: {pos.holding.reviewCondition}</div>
            </>
          ) : <div>{elapsed}일째</div>}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 18px', borderTop: '1px solid var(--color-border-tertiary)', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
          {new Date(pos.registeredAt).toLocaleDateString('ko-KR')} 등록{pos.stopLossReason ? `, 손절 근거: ${pos.stopLossReason}` : ''}
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          <Btn variant="line" onClick={onOpen}>종목 분석 보기</Btn>
          {pos.status === 'active' && (
            <Btn variant="danger" onClick={() => { if (confirm(`${pos.ticker} 포지션을 종료할까요? 종료하면 더는 시세를 따라가지 않습니다.`)) onClose() }}>
              포지션 종료
            </Btn>
          )}
        </span>
      </div>
    </div>
  )
}

export default function PositionsPage() {
  const router = useRouter()
  const { positions, prices, loaded, close } = usePositions()
  const [tab, setTab] = useState<'active' | 'closed'>('active')
  const [open, setOpen] = useState<string | null>(null)

  const active = positions.filter(p => p.status === 'active')
  const closed = positions.filter(p => p.status === 'closed')
  const list = tab === 'active' ? active : closed

  const rows = list.map(pos => {
    const cur = pos.status === 'active' ? prices[pos.ticker]?.price ?? null : null
    const st = fillStateOf(pos, cur)
    const ret = cur != null && st.avgEntry != null ? pctChange(st.avgEntry, cur) : null
    const toStop = cur != null ? pctChange(pos.stopLoss, cur) : null
    return { pos, cur, ret, toStop, ...st }
  })
  const activeRows = tab === 'active' ? rows : []
  const priced = activeRows.filter(r => r.ret != null)
  const avgRet = priced.length ? priced.reduce((s, r) => s + (r.ret as number), 0) / priced.length : null
  const nearStop = activeRows.filter(r => r.toStop != null && r.toStop < NEAR_STOP).length

  let title: React.ReactNode = '포지션을 불러오는 중입니다.'
  if (loaded && active.length === 0) title = '진행 중인 포지션이 없습니다.'
  else if (loaded) title = (
    <>
      평균 {avgRet != null ? <span style={{ color: upDown(avgRet) }}>{signed(avgRet, 1)}%</span> : '—'}
      {nearStop > 0 ? `, ${nearStop}개는 손절선 가까이 있습니다.` : ', 손절선 가까이 있는 포지션은 없습니다.'}
    </>
  )

  return (
    <AuthGuard>
      <PageShell
        kicker={`진행 중 ${active.length}, 종료 ${closed.length}`}
        title={title}
        actions={<SegTabs value={tab} onChange={(k) => { setTab(k); setOpen(null) }} options={[{ key: 'active', label: '진행 중' }, { key: 'closed', label: '종료' }]} />}
        subtitle="점은 지금 가격입니다. 왼쪽 눈금이 손절선, 오른쪽 눈금이 1차 목표가이고, 가운데 눈금은 체결된 평균가입니다."
      >
        {loaded && list.length === 0 ? (
          <Sheet style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: 14 }}>
            {tab === 'active'
              ? <>종목 화면에서 계획을 확인하고 <b style={{ color: 'var(--color-text-primary)' }}>이 계획으로 포지션 등록</b>을 누르면 여기서 따라갑니다.
                  <div style={{ marginTop: 16 }}><Btn onClick={() => router.push('/recommendations')}>기술적 분석에서 종목 찾기</Btn></div></>
              : '종료한 포지션이 없습니다.'}
          </Sheet>
        ) : (
          <Sheet>
            {rows.map(({ pos, cur, ret, avgEntry, filledCount }, i) => {
              const isOpen = open === pos.id
              const meta = SIGNAL_META[pos.signal] ?? SIGNAL_META.watch
              return (
                <div key={pos.id} style={i < rows.length - 1 || isOpen ? rowLine : undefined}>
                  <button
                    className="bf-trail bf-row"
                    onClick={() => setOpen(isOpen ? null : pos.id)}
                    aria-expanded={isOpen}
                    style={{
                      width: '100%', padding: '14px 18px', background: 'none', border: 'none', cursor: 'pointer',
                      color: 'inherit', textAlign: 'left', opacity: pos.status === 'closed' ? 0.7 : 1,
                    }}
                  >
                    <span style={{ minWidth: 0 }}>
                      <b style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600 }}>
                        {pos.ticker} <Pill color={meta.color}>{meta.label}</Pill>
                      </b>
                      <small style={{ display: 'block', fontSize: 12, color: 'var(--color-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pos.name}, {fillLabel(pos, filledCount)}
                      </small>
                    </span>
                    <span className="bf-trail-axis">
                      <TrailAxis stopLoss={pos.stopLoss} avgEntry={avgEntry} target={pos.targets[0]?.price ?? null} current={cur} />
                    </span>
                    <span style={{ textAlign: 'right' }} className="bf-num">
                      <b style={{ display: 'block', fontSize: 15, fontWeight: 600, color: ret != null ? upDown(ret) : 'var(--color-text-secondary)' }}>
                        {ret != null ? `${signed(ret)}%` : '—'}
                      </b>
                      <small style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                        {cur != null ? fmtPrice(pos.ticker, cur) : pos.status === 'closed' ? '종료' : '—'}
                      </small>
                    </span>
                  </button>
                  {isOpen && (
                    <Detail
                      pos={pos}
                      cur={cur}
                      onClose={() => { close(pos.id); setOpen(null) }}
                      onOpen={() => router.push(`/stock/${pos.ticker}?from=position`)}
                    />
                  )}
                </div>
              )
            })}
          </Sheet>
        )}
      </PageShell>
    </AuthGuard>
  )
}
