'use client'

import { useState } from 'react'
import type { StrategyResult, IndicatorSnapshot, HoldingGuide } from '@/types/stock'
import { PlanLadder } from './PriceLines'
import EntryVerdict from './EntryVerdict'
import { strategyDiff } from '@/lib/strategyDiff'

const SIGNAL_META = {
  strong_buy:  { label: '강력 매수', color: 'var(--color-up)' },
  buy:         { label: '매수',      color: 'var(--color-up)' },
  watch:       { label: '관망',      color: 'var(--color-text-secondary)' },
  sell:        { label: '매도',      color: 'var(--color-down)' },
  strong_sell: { label: '강력 매도', color: 'var(--color-down)' },
} as const

function SignalBadge({ signal }: { signal: StrategyResult['signal'] }) {
  const m = SIGNAL_META[signal]
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: m.color }}>
      <i style={{ width: 7, height: 7, borderRadius: 2, background: 'currentColor', display: 'inline-block' }} />
      {m.label}
    </span>
  )
}

function formatPrice(price: number, isKR: boolean): string {
  return isKR
    ? Math.round(price).toLocaleString('ko-KR') + '원'
    : '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// ─── Holding Guide ────────────────────────────────────────────────
function HoldingGuideSection({ holding }: { holding: HoldingGuide }) {
  const minPct    = (holding.minWeeks    / holding.maxWeeks) * 100
  const targetPct = (holding.targetWeeks / holding.maxWeeks) * 100

  return (
    <div>
      <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)' }}>
        보유 기간
      </h4>

      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
          <span style={{ fontSize: 10, color: 'var(--color-text-secondary)' }}>최소 {holding.minWeeks}주</span>
          <span style={{ fontSize: 11, color: 'var(--color-ok)', fontWeight: 600 }}>권장 {holding.targetWeeks}주</span>
          <span style={{ fontSize: 10, color: 'var(--color-text-secondary)' }}>최대 {holding.maxWeeks}주</span>
        </div>
        <div style={{ position: 'relative', height: 4, background: 'var(--color-background-secondary)', borderRadius: 2 }}>
          <div style={{
            position: 'absolute', left: `${minPct}%`,
            width: `${targetPct - minPct}%`, height: '100%',
            background: 'rgba(63,182,139,.35)', borderRadius: 2,
          }} />
          <div style={{
            position: 'absolute', left: `${minPct}%`, transform: 'translateX(-50%)',
            width: 2, height: 8, top: -2, background: 'var(--color-text-secondary)',
          }} />
          <div style={{
            position: 'absolute', left: `${targetPct}%`, transform: 'translateX(-50%)',
            width: 2, height: 8, top: -2, background: 'var(--color-ok)',
          }} />
        </div>
      </div>

      <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', lineHeight: 1.6, display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div><span style={{ color: 'var(--color-down)', fontWeight: 600 }}>손절 조건 </span>{holding.stopCondition}</div>
        <div><span style={{ color: 'var(--color-caution)', fontWeight: 600 }}>재검토 조건 </span>{holding.reviewCondition}</div>
      </div>
    </div>
  )
}

// ─── Props ────────────────────────────────────────────────────────
interface Props {
  ticker: string
  name?: string
  strategy: StrategyResult | null
  snapshot: IndicatorSnapshot | null
  isLoading: boolean
  isGeminiAnalysis?: boolean
  isFallback: boolean
  fromCache: boolean
  fromDB?: boolean
  fromRecommendation?: boolean
  livePrice?: number | null
  liveExt?: import('@/types/price').ExtInfo | null
  onAnalyze: (entryPrice?: number) => void
  /** 하루 고정 전략이면 그 기준 거래일 */
  fixedAsOf?: string | null
  /** 같은 거래일 전략을 새로 만들었을 때 이전 전략 */
  previous?: StrategyResult | null
  onRegenerate?: () => void
}

export default function StrategyPanel({
  ticker, name, strategy, snapshot, isLoading, isGeminiAnalysis, isFallback, fromCache, fromDB, fromRecommendation,
  livePrice, liveExt,
  onAnalyze, fixedAsOf, previous, onRegenerate,
}: Props) {
  const [showRaw,          setShowRaw]          = useState(false)
  const [registering,      setRegistering]      = useState(false)
  const [registerState,    setRegisterState]    = useState<'idle' | 'ok' | 'ok_updated' | 'err'>('idle')
  const [confirmOverwrite, setConfirmOverwrite] = useState<{ id: string; registeredAt: string } | null>(null)
  const [entryPriceInput,  setEntryPriceInput]  = useState('')
  const isKR = /^\d{6}$/.test(ticker)

  // 빈 문자열 → undefined(미입력), 유효 양수 → number, 그 외 → NaN
  const parsedEntryPrice: number | undefined = (() => {
    const raw = entryPriceInput.trim()
    if (raw === '') return undefined
    const cleaned = raw.replace(/,/g, '')
    if (!/^\d+(\.\d+)?$/.test(cleaned)) return NaN  // 문자·특수문자·복수 소수점
    const n = +cleaned
    return n > 0 ? n : NaN                           // 0 또는 음수 불가
  })()
  const entryPriceInvalid = entryPriceInput.trim() !== '' && (parsedEntryPrice === undefined || isNaN(parsedEntryPrice as number))

  const finishWith = (state: typeof registerState) => {
    setRegisterState(state)
    setRegistering(false)
    setTimeout(() => setRegisterState('idle'), 3000)
  }

  const handleRegister = async () => {
    if (!strategy) return
    setRegistering(true)
    setRegisterState('idle')
    try {
      let all: Array<{ ticker: string; id: string; registeredAt: string; status: string }> = []
      try {
        const r = await fetch('/api/positions')
        all     = await r.json()
      } catch {}
      const existing = all.find(p => p.ticker === ticker.toUpperCase() && p.status === 'active')

      if (existing) {
        setConfirmOverwrite({ id: existing.id, registeredAt: existing.registeredAt })
        setRegistering(false)
        return
      }

      const res = await fetch('/api/positions', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ ticker, name: name ?? ticker, strategy }),
      })
      finishWith(res.ok ? 'ok' : 'err')
    } catch {
      finishWith('err')
    }
  }

  const handleConfirmOverwrite = async () => {
    if (!confirmOverwrite || !strategy) return
    setConfirmOverwrite(null)
    setRegistering(true)
    try {
      const res = await fetch('/api/positions', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ id: confirmOverwrite.id, strategy }),
      })
      finishWith(res.ok ? 'ok_updated' : 'err')
    } catch {
      finishWith('err')
    }
  }

  const fmt = (v: number) => formatPrice(v, isKR)
  const current = livePrice ?? snapshot?.close ?? null
  const pct = (to: number) => current != null ? ((to - current) / current) * 100 : null
  const pctTag = (to: number, color?: string) => {
    const p = pct(to)
    return p == null ? null : <small style={{ fontSize: 11, color: color ?? 'var(--color-text-secondary)', marginLeft: 6 }}>{p >= 0 ? '+' : ''}{p.toFixed(1)}%</small>
  }
  const h4: React.CSSProperties = { margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)' }
  const li: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0', fontSize: 13, color: 'var(--color-text-sub)' }
  const tag = (text: string, title?: string) => (
    <span title={title} style={{ fontSize: 11, padding: '1px 7px', borderRadius: 9, background: 'var(--color-background-secondary)', color: 'var(--color-text-secondary)' }}>{text}</span>
  )
  const registered = registerState === 'ok' || registerState === 'ok_updated'

  return (
    <div>
      {/* 진입 판단 (관리자, 미국 113종목) */}
      {!isLoading && strategy && (
        <div style={{ marginBottom: 8 }}>
          <EntryVerdict ticker={ticker} strategy={strategy} price={current} fmt={fmt} />
        </div>
      )}

      {/* 계획 머리줄 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, margin: '28px 0 12px', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>계획</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--color-text-secondary)' }}>
          {strategy && <span>{fixedAsOf ? `${fixedAsOf} 종가 기준` : new Date(strategy.generatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}, Gemini</span>}
          {strategy && fromDB && tag('등록한 포지션의 계획')}
          {strategy && fromRecommendation && !fromDB && tag('오늘의 추천 계획')}
          {strategy && fromCache && !fixedAsOf && !fromDB && !fromRecommendation && tag('저장된 계획')}
          {strategy && fixedAsOf && !fromDB && !fromRecommendation && onRegenerate && (
            <button
              onClick={() => { if (confirm('같은 거래일 계획을 새로 만들면 지금 계획을 대체합니다. 진행할까요?')) onRegenerate() }}
              disabled={isLoading}
              style={{ fontSize: 12, background: 'none', border: 'none', padding: 0, color: 'var(--color-text-secondary)', textDecoration: 'underline', cursor: 'pointer' }}
            >
              새로 만들기
            </button>
          )}
        </div>
      </div>

      <section style={{ background: 'var(--color-background-primary)', border: '1px solid var(--color-border-secondary)', borderRadius: 'var(--radius-card)', overflow: 'hidden' }}>
        {/* 로딩 */}
        {isLoading && (
          <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--color-text-secondary)', fontSize: 13 }}>
            <div style={{
              width: 24, height: 24, borderRadius: '50%', margin: '0 auto 12px',
              border: '2px solid var(--color-border-secondary)', borderTopColor: 'var(--color-accent-primary)',
              animation: 'spin 0.7s linear infinite',
            }} />
            {isGeminiAnalysis ? '지표를 계산하고 Gemini가 계획을 세우는 중입니다. 5~10초 걸립니다.' : '저장된 계획을 확인하는 중입니다.'}
          </div>
        )}

        {/* 결과 없음 */}
        {!isLoading && !strategy && (
          <div style={{ padding: '32px 20px', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: 14 }}>
            <div style={{ marginBottom: 14 }}>이 종목의 계획이 아직 없습니다. 차트와 지표를 읽고 진입가·손절선·목표가를 정합니다.</div>
            <button onClick={() => onAnalyze(parsedEntryPrice)} style={primaryBtn}>계획 세우기</button>
          </div>
        )}

        {!isLoading && strategy && snapshot && (
          <>
            {isFallback && (
              <div style={{ padding: '10px 18px', fontSize: 12, color: 'var(--color-warning-text)', background: 'var(--color-warning-bg)', borderBottom: '1px solid var(--color-border-tertiary)' }}>
                Gemini에 연결하지 못해 규칙으로 만든 계획입니다.
              </div>
            )}

            {/* 요약 + 이전 계획과 차이 */}
            <div style={{ padding: '16px 18px 0' }}>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: 'var(--color-text-sub)' }}>
                <span style={{ marginRight: 8 }}><SignalBadge signal={strategy.signal} /></span>
                {strategy.summary}
              </p>
              {previous && (() => {
                const d = strategyDiff(previous, strategy, fmt)
                return (
                  <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--color-text-secondary)' }}>
                    <b style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>이전 계획 대비</b> {d.length ? d.join(', ') : '달라진 점 없음'}
                  </p>
                )
              })()}
            </div>

            {/* 손절선과 목표 막대 */}
            <div style={{ padding: '16px 18px 14px' }}>
              <h4 style={h4}>손절선과 목표</h4>
              <PlanLadder
                stopLoss={strategy.buyStrategy.stopLoss}
                entries={strategy.buyStrategy.entries}
                targets={strategy.sellStrategy.targets}
                current={current}
                fmt={fmt}
              />
              {liveExt && (
                <div style={{ marginTop: 6, fontSize: 11, color: liveExt.change >= 0 ? 'var(--color-up)' : 'var(--color-down)' }}>
                  {liveExt.type === 'pre' ? '장전' : '시간외'} {fmt(liveExt.price)} {liveExt.changePct >= 0 ? '+' : ''}{liveExt.changePct.toFixed(2)}%
                </div>
              )}
            </div>

            {/* 분할 매수 · 매도 · 리스크 */}
            <div className="bf-cols3" style={{ borderTop: '1px solid var(--color-border-tertiary)' }}>
              <div style={{ padding: '14px 18px' }}>
                <h4 style={h4}>{strategy.buyStrategy.type === 'split' ? `분할 매수 (${strategy.buyStrategy.entries.length}회)` : '일괄 매수'}</h4>
                {strategy.buyStrategy.entries.map((e, i) => (
                  <div key={i} style={li} title={e.reason}>
                    <span>{strategy.buyStrategy.type === 'split' ? `${i + 1}차 ${e.ratio}%` : '진입가'}</span>
                    <span className="bf-num"><b style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>{fmt(e.price)}</b>{pctTag(e.price)}</span>
                  </div>
                ))}
              </div>
              <div style={{ padding: '14px 18px' }}>
                <h4 style={h4}>매도</h4>
                {strategy.sellStrategy.targets.map((t, i) => (
                  <div key={i} style={li} title={t.reason}>
                    <span>{i + 1}차 목표{t.ratio ? ` ${t.ratio}%` : ''}</span>
                    <span className="bf-num"><b style={{ color: 'var(--color-up)', fontWeight: 600 }}>{fmt(t.price)}</b>{pctTag(t.price, 'var(--color-up)')}</span>
                  </div>
                ))}
                <div style={li} title={strategy.buyStrategy.stopLossReason}>
                  <span>손절</span>
                  <span className="bf-num"><b style={{ color: 'var(--color-down)', fontWeight: 600 }}>{fmt(strategy.buyStrategy.stopLoss)}</b>{pctTag(strategy.buyStrategy.stopLoss, 'var(--color-down)')}</span>
                </div>
              </div>
              <div style={{ padding: '14px 18px' }}>
                <h4 style={h4}>주요 리스크</h4>
                {strategy.risks.length === 0 && <div style={li}>따로 적은 리스크가 없습니다.</div>}
                {strategy.risks.map((r, i) => (
                  <div key={i} style={{ ...li, display: 'block', lineHeight: 1.5 }}>{r}</div>
                ))}
              </div>
            </div>

            {/* 손절 근거 · 보유 기간 */}
            {(strategy.buyStrategy.stopLossReason || strategy.holding) && (
              <div className="bf-cols2" style={{ borderTop: '1px solid var(--color-border-tertiary)' }}>
                <div style={{ padding: '14px 18px', fontSize: 13, color: 'var(--color-text-sub)', lineHeight: 1.6 }}>
                  <h4 style={h4}>손절 근거</h4>
                  {strategy.buyStrategy.stopLossReason || '—'}
                </div>
                <div style={{ padding: '14px 18px' }}>
                  {strategy.holding ? <HoldingGuideSection holding={strategy.holding} /> : null}
                </div>
              </div>
            )}

            {/* 등록 */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: '14px 18px', borderTop: '1px solid var(--color-border-tertiary)', flexWrap: 'wrap' }}>
              {confirmOverwrite ? (
                <>
                  <span style={{ fontSize: 13, color: 'var(--color-caution)' }}>
                    {new Date(confirmOverwrite.registeredAt).toLocaleDateString('ko-KR')}에 등록한 포지션이 있습니다. 지금 계획으로 바꿀까요?
                  </span>
                  <span style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => setConfirmOverwrite(null)} style={lineBtn}>취소</button>
                    <button onClick={handleConfirmOverwrite} style={primaryBtn}>지금 계획으로 바꾸기</button>
                  </span>
                </>
              ) : (
                <>
                  <span style={{ fontSize: 13, color: registered ? 'var(--color-ok)' : registerState === 'err' ? 'var(--color-up)' : 'var(--color-text-secondary)' }}>
                    {registerState === 'ok' ? '등록했습니다. 포지션 화면에서 따라갑니다.'
                      : registerState === 'ok_updated' ? '기존 포지션을 지금 계획으로 바꿨습니다.'
                      : registerState === 'err' ? '등록하지 못했습니다. 다시 눌러 주세요.'
                      : '등록하면 체결과 손절·목표 도달을 매일 따라갑니다.'}
                  </span>
                  <button onClick={handleRegister} disabled={registering || registered} style={{ ...primaryBtn, opacity: registering || registered ? 0.6 : 1, cursor: registering || registered ? 'default' : 'pointer' }}>
                    {registering ? '확인 중…' : registered ? '등록됨' : '이 계획으로 포지션 등록'}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </section>

      {/* 다시 계획 세우기 · 원문 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--color-text-secondary)' }}>
        <label htmlFor="entry-price">진입가를 정해 두고 다시 세우기</label>
        <input
          id="entry-price"
          type="text"
          inputMode="decimal"
          value={entryPriceInput}
          onChange={e => setEntryPriceInput(e.target.value)}
          placeholder={isKR ? '예: 75000 (선택)' : '예: 185.50 (선택)'}
          style={{
            width: 150, padding: '6px 10px', borderRadius: 8, fontSize: 12, outline: 'none',
            border: `1px solid ${entryPriceInvalid ? 'var(--color-error-border)' : 'var(--color-border-secondary)'}`,
            background: 'var(--color-background-primary)',
            color: entryPriceInvalid ? 'var(--color-error-text)' : 'var(--color-text-primary)',
          }}
        />
        {entryPriceInvalid && <span style={{ color: 'var(--color-error-text)' }}>숫자만 입력하세요</span>}
        <button onClick={() => onAnalyze(parsedEntryPrice)} disabled={isLoading || entryPriceInvalid} style={{ ...lineBtn, opacity: isLoading ? 0.6 : 1 }}>
          {isLoading ? '세우는 중…' : strategy ? 'Gemini로 다시 세우기' : '계획 세우기'}
        </button>
        {strategy && (
          <button onClick={() => setShowRaw(!showRaw)} style={{ marginLeft: 'auto', background: 'none', border: 'none', padding: 0, color: 'var(--color-text-secondary)', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>
            {showRaw ? 'AI 응답 원문 숨기기' : 'AI 응답 원문 보기'}
          </button>
        )}
      </div>
      {showRaw && strategy && (
        <pre style={{
          marginTop: 8, fontSize: 11, color: 'var(--color-text-secondary)', fontFamily: 'inherit',
          background: 'var(--color-background-primary)', border: '1px solid var(--color-border-secondary)', borderRadius: 8,
          padding: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 240, overflowY: 'auto',
        }}>
          {strategy.rawText}
        </pre>
      )}
    </div>
  )
}

const primaryBtn: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', whiteSpace: 'nowrap',
  background: 'var(--color-accent-primary)', color: '#fff', fontSize: 13, fontWeight: 600,
}
const lineBtn: React.CSSProperties = {
  padding: '7px 12px', borderRadius: 8, cursor: 'pointer', whiteSpace: 'nowrap',
  border: '1px solid var(--color-border-secondary)', background: 'var(--color-background-secondary)',
  color: 'var(--color-text-primary)', fontSize: 12, fontWeight: 500,
}
