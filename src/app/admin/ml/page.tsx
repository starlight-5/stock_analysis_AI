'use client'
/**
 * 관리자 전용: 타점 대시보드 — 딥러닝 예측 × 가상 분석가 토론 × 진입 판단 일일 기록.
 *
 *   히어로     : 날짜 선택·실행 상태, 배경은 SPY 60일 캔들 (실제 일봉)
 *   지표 카드  : 지금 진입 · 토론 · 예측 · 환각률
 *   본문       : 지금 진입 종목(30일 추이) | 토론 후보(사회자 요약, 눌러서 분석가 의견)
 *                누적 성적표                | 예측 순위 (상위 15 / 지금 진입 / 비추천 / 판단 보류)
 */
import { Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import AdminGuard from '@/components/AdminGuard'
import { HEADER_H, BOTTOM_NAV_H } from '@/components/ui'
import { VERDICT_LABEL, type Verdict } from '@/lib/pipeline/verdict'

type Run = { date: string; status: string; step: string; startedAt: string; finishedAt: string | null; mailSentAt: string | null }
type Line = { key: string; name: string; n: number; hitRate: number | null; avgReturn: number | null }
type Pred = {
  ticker: string; pUp: number; pFlat: number; pDown: number; hold: boolean; holdReason: string | null; adxRule: boolean
  verdict?: string | null; verdictReasons?: string[] | null
}
type Cand = { ticker: string; source: string; rank: number }
type Summary = {
  ticker: string; score: number; model: string; hallucinationRate: number; numbersTotal: number; numbersUnsupported: number
  invalidCitations: number; elapsedMs: number
  moderator: { summary: string; consensus: string[]; disputes: string[]; watch: { variable: string; facts: string[] }[] }
}
type Opinion = {
  ticker: string; analyst: string; round: number; stance: string; confidence: number
  payload: { thesis?: string; rebuttal?: string; target?: string; change_reason?: string; risks?: string[] }
}
type Outcome = { ticker: string; label: number; hitDay: number | null; exitReturn: number }
type Bar = { d: string; o: number; h: number; l: number; c: number }
type Day = {
  run: (Run & { log: string[]; progress: Record<string, unknown> }) | null
  predictions: Pred[]; candidates: Cand[]; summaries: Summary[]; opinions: Opinion[]; outcomes: Outcome[]
  spark?: Record<string, number[]>; spy?: Bar[]
}

const ANALYST: Record<string, string> = { value: '가치투자자', growth: '성장주 발굴가', macro: '매크로 전략가', risk: '리스크 관리자' }
const STATUS: Record<string, [string, string]> = {
  done: ['완료', '#34D399'], running: ['진행 중', '#FBBF24'], pending: ['대기', '#9CA3AF'],
  holiday: ['휴장', '#9CA3AF'], error: ['오류', '#F87171'],
}
const LABEL: Record<number, string> = { 1: '목표가 먼저', 0: '시간 초과', [-1]: '손절가 먼저' }
const VERDICT_COLOR: Record<Verdict, string> = { enter: 'var(--color-up)', wait: 'var(--mlx-muted)', avoid: 'var(--color-down)' }

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '—' : `${(x * 100).toFixed(d)}%`)
const sgn = (x: number) => `${x > 0 ? '+' : ''}${x}`
const tone = (x: number | null | undefined) => {
  if (x == null || x === 0) return 'var(--mlx-muted)'
  return x > 0 ? 'var(--color-up)' : 'var(--color-down)'
}

/* ── 작은 그림들 ───────────────────────────────────────────── */

function Spark({ data, w = 84, h = 28 }: Readonly<{ data?: number[]; w?: number; h?: number }>) {
  if (!data || data.length < 2) return <span style={{ color: 'var(--mlx-muted)', fontSize: 12 }}>—</span>
  const lo = Math.min(...data), hi = Math.max(...data), span = hi - lo || 1
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - 2 - ((v - lo) / span) * (h - 4)}`).join(' ')
  const up = data[data.length - 1] >= data[0]
  const chg = (data[data.length - 1] / data[0] - 1) * 100
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`30거래일 ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%`}>
      <polyline points={pts} fill="none" stroke={up ? 'var(--color-up)' : 'var(--color-down)'} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

/** 히어로 배경: SPY 실제 일봉 캔들 (오른쪽으로 갈수록 진하게) */
function Candles({ bars }: Readonly<{ bars?: Bar[] }>) {
  const uid = useId().replace(/:/g, '')
  if (!bars || bars.length < 5) return null
  const W = 720, H = 200
  const lo = Math.min(...bars.map((b) => b.l)), hi = Math.max(...bars.map((b) => b.h)), span = hi - lo || 1
  const y = (v: number) => H - 8 - ((v - lo) / span) * (H - 16)
  const step = W / bars.length
  return (
    <svg className="mlx-candles" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`fade${uid}`} x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id={`mask${uid}`}><rect width={W} height={H} fill={`url(#fade${uid})`} /></mask>
      </defs>
      <g mask={`url(#mask${uid})`}>
        {bars.map((b, i) => {
          const x = i * step + step / 2
          const c = b.c >= b.o ? '#3B82F6' : '#24427A'
          return (
            <g key={b.d}>
              <line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} stroke={c} strokeWidth="1" />
              <rect x={x - step * 0.3} width={step * 0.6} y={y(Math.max(b.o, b.c))} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} fill={c} />
            </g>
          )
        })}
      </g>
    </svg>
  )
}

function Badge({ status }: Readonly<{ status: string }>) {
  const [label, c] = STATUS[status] ?? [status, '#9CA3AF']
  return (
    <span className="mlx-pill">
      <span style={{ width: 8, height: 8, borderRadius: 8, background: c, boxShadow: `0 0 8px ${c}` }} />
      {label}
    </span>
  )
}

function Panel({ id, title, icon, action, children, className = '' }: Readonly<{
  id: string; title: string; icon: string; action?: React.ReactNode; children: React.ReactNode; className?: string
}>) {
  return (
    <section id={id} className={`mlx-panel ${className}`}>
      <header className="mlx-panel-head">
        <h2><span aria-hidden="true">{icon}</span>{title}</h2>
        {action && <div className="mlx-panel-action">{action}</div>}
      </header>
      {children}
    </section>
  )
}

/* ── 페이지 ────────────────────────────────────────────────── */

const NAV: [string, string, string][] = [
  ['mlx-overview', '요약', '◎'], ['mlx-enter', '지금 진입', '★'], ['mlx-debate', '토론 후보', '▤'],
  ['mlx-rank', '예측 순위', '▲'], ['mlx-score', '누적 성적표', '◆'], ['mlx-logs', '실행 로그', '≡'],
]

type Tab = 'top' | 'enter' | 'avoid' | 'hold'
const TABS: [Tab, string][] = [['top', '상위 15'], ['enter', '지금 진입'], ['avoid', '비추천'], ['hold', '판단 보류']]

function MlDaily() {
  const router = useRouter()
  const params = useSearchParams()
  const [runs, setRuns] = useState<Run[]>([])
  const [card, setCard] = useState<Line[]>([])
  const [resolved, setResolved] = useState(0)
  // 날짜 목록 상태: 받기 전에는 '기록 없음' 문구를 띄우지 않는다
  const [listState, setListState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [day, setDay] = useState<Day | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('top')
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState('mlx-overview')
  // Next 는 이전에 본 화면을 숨긴 채 DOM 에 남겨 둘 수 있어서, 구역은 이 화면 안에서만 찾는다
  const rootRef = useRef<HTMLDivElement>(null)
  const lockUntil = useRef(0) // 메뉴를 누른 직후 부드러운 스크롤 동안은 누른 항목을 유지
  const date = params.get('date') ?? runs[0]?.date ?? null

  const loadList = () => fetch('/api/admin/ml/daily').then((r) => {
    if (!r.ok) throw new Error(String(r.status))
    return r.json()
  }).then((j) => {
    setRuns(j.runs ?? []); setCard(j.scorecard ?? []); setResolved(j.resolved ?? 0); setListState('ok')
  }).catch(() => setListState('error'))
  useEffect(() => { void loadList() }, [])
  useEffect(() => {
    if (!date) return
    setDay(null)
    fetch(`/api/admin/ml/daily?date=${date}`).then((r) => r.json()).then(setDay).catch(() => setDay(null))
  }, [date])

  // 사이드바: 화면 위쪽 35% 선을 지난 구역을 강조
  useEffect(() => {
    if (!day) return
    const onScroll = () => {
      if (Date.now() < lockUntil.current) return
      // 두 열이라 문서 순서 대신 '가장 최근에 위로 지나간' 구역(=top 이 가장 큰 것)을 고른다
      const line = Math.max(140, window.innerHeight * 0.35)
      let cur = NAV[0][0], best = -Infinity
      for (const [id] of NAV) {
        const top = rootRef.current?.querySelector(`#${id}`)?.getBoundingClientRect().top
        if (top != null && top <= line && top > best) { best = top; cur = id }
      }
      setActive(cur)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [day])

  const resume = async () => {
    if (!date) return
    setBusy(true)
    try {
      await fetch(`/api/cron/ml-daily?date=${date}`)
      await loadList()
      setDay(await fetch(`/api/admin/ml/daily?date=${date}`).then((r) => r.json()))
    } finally { setBusy(false) }
  }

  const sum = useMemo(() => new Map((day?.summaries ?? []).map((s) => [s.ticker, s])), [day])
  const pred = useMemo(() => new Map((day?.predictions ?? []).map((p) => [p.ticker, p])), [day])
  const outc = useMemo(() => new Map((day?.outcomes ?? []).map((o) => [o.ticker, o])), [day])
  const preds = day?.predictions ?? []
  const ranked = preds.filter((p) => !p.hold)
  const rankOf = new Map(ranked.map((p, i) => [p.ticker, i + 1]))
  const holds = preds.filter((p) => p.hold)
  const enters = preds.filter((p) => p.verdict === 'enter')
  const avoidN = preds.filter((p) => p.verdict === 'avoid').length
  const halluc = day?.summaries.length ? day.summaries.reduce((s, x) => s + x.hallucinationRate, 0) / day.summaries.length : null
  const tabRows: Pred[] = {
    top: ranked.slice(0, 15),
    enter: enters,
    avoid: preds.filter((p) => p.verdict === 'avoid'),
    hold: holds,
  }[tab]

  return (
    <div ref={rootRef} className="mlx" style={{ paddingTop: HEADER_H + 20, paddingBottom: BOTTOM_NAV_H + 32 }}>
      <style>{CSS}</style>
      <div className="mlx-shell">
        {/* ── 사이드바 ── */}
        <aside className="mlx-side" aria-label="타점 메뉴">
          <div className="mlx-side-brand"><b>타점</b><small>관리자 전용</small></div>
          <nav className="mlx-side-nav">
            {NAV.map(([id, label, icon]) => {
              const count: Record<string, number | null> = {
                'mlx-enter': day ? enters.length : null, 'mlx-debate': day ? day.candidates.length : null,
                'mlx-rank': day ? ranked.length : null, 'mlx-score': resolved,
              }
              return (
                <a key={id} href={`#${id}`} className={active === id ? 'on' : ''} aria-current={active === id ? 'true' : undefined}
                  onClick={(e) => {
                    e.preventDefault()
                    rootRef.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    setActive(id)
                    lockUntil.current = Date.now() + 1200
                  }}>
                  <span aria-hidden="true">{icon}</span>{label}
                  {count[id] != null && <em>{count[id]}</em>}
                </a>
              )
            })}
          </nav>
          <div className="mlx-side-dates">
            <h3>실행 날짜</h3>
            {listState === 'loading' && <p>불러오는 중</p>}
            {listState === 'ok' && runs.length === 0 && <p>아직 실행 기록이 없습니다.</p>}
            {runs.map((r) => (
              <button key={r.date} className={r.date === date ? 'on' : ''} onClick={() => router.push(`/admin/ml?date=${r.date}`)}>
                <span>{r.date}</span>
                <i style={{ background: (STATUS[r.status] ?? ['', '#9CA3AF'])[1] }} title={(STATUS[r.status] ?? [r.status])[0]} />
              </button>
            ))}
          </div>
          <label className="mlx-side-select">
            <span className="mlx-sr">실행 날짜</span>
            <select value={date ?? ''} onChange={(e) => router.push(`/admin/ml?date=${e.target.value}`)} disabled={!runs.length}>
              {runs.map((r) => <option key={r.date} value={r.date}>{r.date} 장</option>)}
            </select>
          </label>
          <button className="mlx-btn ghost mlx-side-home" onClick={() => router.push('/admin')}>관리 홈</button>
        </aside>

      <div className="mlx-wrap">
        {/* ── 히어로 ── */}
        <section id="mlx-overview" className="mlx-hero">
          <Candles bars={day?.spy} />
          <div className="mlx-hero-top">
            <div>
              <h1>오늘의 타점</h1>
              <p>딥러닝 예측과 가상 분석가 4명의 토론으로 매긴 미국 113종목 진입 판단입니다. 참고용이며 투자 권유가 아닙니다.</p>
            </div>
            <div className="mlx-hero-ctrl">
              {day?.run && <Badge status={day.run.status} />}
              {date && <span className="mlx-pill">{date} 장{day?.run?.mailSentAt ? ', 메일 보냄' : ''}</span>}
              {day?.run && day.run.status !== 'done' && day.run.status !== 'holiday' && (
                <button className="mlx-btn" onClick={resume} disabled={busy}>{busy ? '실행 중…' : '이어서 실행'}</button>
              )}
            </div>
          </div>

          <div className="mlx-stats">
            <div className="mlx-stat accent">
              <span>지금 진입</span>
              <strong>{day ? `${enters.length}종목` : '—'}</strong>
              <em>{enters.length ? enters.map((p) => p.ticker).join(', ') : '조건을 모두 갖춘 종목 없음'}</em>
            </div>
            <div className="mlx-stat">
              <span>토론</span>
              <strong>{day ? `${day.summaries.length} / ${day.candidates.length}` : '—'}</strong>
              <em>딥러닝 상위 4 + 무작위 4</em>
            </div>
            <div className="mlx-stat">
              <span>예측 종목</span>
              <strong>{day ? ranked.length : '—'}</strong>
              <em>{holds.length ? `판단 보류 ${holds.map((h) => h.ticker).join(', ')}` : '판단 보류 없음'}, 비추천 {avoidN}</em>
            </div>
            <div className="mlx-stat">
              <span>평균 환각률</span>
              <strong>{pct(halluc)}</strong>
              <em>토론에서 근거 없이 나온 숫자 비율</em>
            </div>
          </div>
        </section>

        {!date && listState === 'loading' && <div className="mlx-empty">실행 기록을 불러오는 중입니다.</div>}
        {!date && listState === 'error' && <div className="mlx-empty">실행 기록을 불러오지 못했습니다. 새로고침해 보세요.</div>}
        {!date && listState === 'ok' && <div className="mlx-empty">첫 실행을 기다리는 중입니다. 평일 미국 장 마감 뒤(KST 07:10부터) 자동으로 시작됩니다.</div>}
        {date && !day && <div className="mlx-empty">{date} 기록을 불러오는 중입니다.</div>}

        {day && (
          <div className="mlx-grid">
            <div className="mlx-col">
            {/* ── 지금 진입 ── */}
            <Panel id="mlx-enter" title="지금 진입" icon="★" action={`${date} 종가 기준`} className="a">
              {enters.length === 0 ? (
                <div className="mlx-none">오늘은 상위 20% 상승 확률과 토론 찬성·상승 추세를 함께 갖춘 종목이 없습니다.</div>
              ) : (
                <table className="mlx-table">
                  <thead><tr><th>종목</th><th className="r">상승 확률</th><th className="r">토론</th><th className="r">30일</th></tr></thead>
                  <tbody>{enters.map((p) => {
                    const s = sum.get(p.ticker)
                    return (
                      <tr key={p.ticker} title={(p.verdictReasons ?? []).join('\n')}>
                        <td><b>{p.ticker}</b><small>{rankOf.get(p.ticker)}위</small></td>
                        <td className="r num">{pct(p.pUp, 0)}</td>
                        <td className="r num" style={{ color: tone(s?.score) }}>{s ? sgn(s.score) : '—'}</td>
                        <td className="r"><Spark data={day.spark?.[p.ticker]} /></td>
                      </tr>
                    )
                  })}</tbody>
                </table>
              )}
              <p className="mlx-foot">종목 화면에서는 현재가를 더해 다시 판단합니다. 1차 진입가보다 1% 넘게 위면 대기로 바뀝니다.</p>
            </Panel>
            {/* ── 누적 성적표 ── */}
            <Panel id="mlx-score" title="누적 성적표" icon="◆" action={`확정 ${resolved}건`} className="c">
              <ul className="mlx-rows">
                <li className="head"><span>비교 대상</span><span>건수</span><span>목표 먼저</span><span>평균</span></li>
                {card.map((l) => (
                  <li key={l.key} className={l.key === 'verdict_enter' ? 'hl' : ''}>
                    <span>{l.name}</span>
                    <span className="num">{l.n}</span>
                    <span className="num">{pct(l.hitRate, 0)}</span>
                    <span className="num" style={{ color: tone(l.avgReturn) }}>{l.avgReturn == null ? '—' : `${l.avgReturn > 0 ? '+' : ''}${(l.avgReturn * 100).toFixed(2)}%`}</span>
                  </li>
                ))}
              </ul>
              <p className="mlx-foot">예측일 종가에 사서 10거래일 안에 +2ATR(목표)와 −1ATR(손절) 중 먼저 닿은 쪽으로 셉니다. 3개월은 쌓여야 비교할 만합니다.</p>
            </Panel>

            </div>

            <div className="mlx-col">
            {/* ── 토론 후보 ── */}
            <Panel id="mlx-debate" title="토론 후보" icon="▤" action="눌러서 분석가 의견 보기" className="b">
              <ul className="mlx-news">
                {day.candidates.map((c) => {
                  const s = sum.get(c.ticker); const p = pred.get(c.ticker); const o = outc.get(c.ticker)
                  const isOpen = open === c.ticker
                  const v = p?.verdict as Verdict | undefined
                  return (
                    <li key={c.ticker}>
                      <button className="mlx-news-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.ticker)}>
                        <span className="mlx-tile">
                          <b>{c.ticker}</b>
                          <Spark data={day.spark?.[c.ticker]} w={70} h={22} />
                        </span>
                        <span className="mlx-news-body">
                          <span className="mlx-news-title">
                            {c.source === 'dl_top' ? `딥러닝 ${c.rank}위` : '무작위 선정'}, 상승 확률 {pct(p?.pUp, 0)}
                            {v && <span className="mlx-chip" style={{ color: VERDICT_COLOR[v], borderColor: VERDICT_COLOR[v] }}>{VERDICT_LABEL[v]}</span>}
                          </span>
                          <span className="mlx-news-text">{s?.moderator.summary ?? '토론 결과 없음'}</span>
                        </span>
                        <span className="mlx-news-meta">
                          <strong style={{ color: tone(s?.score) }}>{s ? sgn(s.score) : '—'}</strong>
                          <small>{o ? `${LABEL[o.label]} ${pct(o.exitReturn, 1)}` : '결과 대기'}</small>
                        </span>
                      </button>
                      {isOpen && s && <Detail s={s} ops={day.opinions.filter((x) => x.ticker === c.ticker)} />}
                    </li>
                  )
                })}
              </ul>
            </Panel>

            {/* ── 예측 순위 ── */}
            <Panel
              id="mlx-rank" title="예측 순위" icon="▲" className="d"
              action={(
                <div className="mlx-tabs" role="tablist" aria-label="예측 목록">
                  {TABS.map(([k, label]) => (
                    <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
                  ))}
                </div>
              )}
            >
              <div className="mlx-scroll">
                <table className="mlx-table">
                  <thead><tr><th>순위</th><th>종목</th><th className="r">상승</th><th className="r">시간 초과</th><th className="r">하락</th><th>추세</th><th>진입 판단</th><th className="r">결과</th></tr></thead>
                  <tbody>
                    {tabRows.length === 0 && <tr><td colSpan={8} className="mlx-none">해당하는 종목이 없습니다.</td></tr>}
                    {tabRows.map((p) => {
                      const o = outc.get(p.ticker); const v = p.verdict as Verdict | undefined
                      return (
                        <tr key={p.ticker}>
                          <td className="num dim">{rankOf.get(p.ticker) ?? '—'}</td>
                          <td><b>{p.ticker}</b>{p.hold && <small>{p.holdReason}</small>}</td>
                          <td className="r num" style={{ color: 'var(--color-up)' }}>{pct(p.pUp)}</td>
                          <td className="r num dim">{pct(p.pFlat)}</td>
                          <td className="r num" style={{ color: 'var(--color-down)' }}>{pct(p.pDown)}</td>
                          <td className="dim">{p.adxRule ? 'ADX 상승' : ''}</td>
                          <td style={{ color: v ? VERDICT_COLOR[v] : undefined, fontWeight: v === 'enter' ? 700 : 500 }}>{v ? VERDICT_LABEL[v] : '—'}</td>
                          <td className="r dim">{o ? `${LABEL[o.label]} ${pct(o.exitReturn, 1)}` : '대기'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
            </div>
          </div>
        )}

        {day?.run && (
          <details id="mlx-logs" className="mlx-log">
            <summary>실행 로그 (단계 {day.run.step})</summary>
            <pre>{(day.run.log ?? []).join('\n')}</pre>
          </details>
        )}
        <p className="mlx-legal">가격 데이터는 Tiingo(개인 내부 사용 한정). 분석가는 가상 인물이며 실제 인물의 의견이 아닙니다.</p>
      </div>
      </div>
    </div>
  )
}

function Detail({ s, ops }: Readonly<{ s: Summary; ops: Opinion[] }>) {
  const list = (title: string, xs: string[]) => xs.length > 0 && (
    <div><h3>{title}</h3><ul>{xs.map((x) => <li key={x}>{x}</li>)}</ul></div>
  )
  return (
    <div className="mlx-detail">
      <div className="mlx-analysts">
        {Object.keys(ANALYST).map((a) => {
          const r1 = ops.find((o) => o.analyst === a && o.round === 1)
          const r2 = ops.find((o) => o.analyst === a && o.round === 2)
          return (
            <div key={a} className="mlx-analyst">
              <b>{ANALYST[a]}</b>
              <small>
                {r1 ? `${r1.stance}(${r1.confidence})` : '—'} → {r2 ? `${r2.stance}(${r2.confidence})` : '—'}
                {r2?.payload.target && `, ${ANALYST[r2.payload.target] ?? r2.payload.target} 반박`}
              </small>
              {r1?.payload.thesis && <p>{r1.payload.thesis}</p>}
              {r2?.payload.rebuttal && <p className="dim">반박: {r2.payload.rebuttal}</p>}
            </div>
          )
        })}
      </div>
      <div className="mlx-lists">
        {list('합의한 점', s.moderator.consensus ?? [])}
        {list('쟁점', s.moderator.disputes ?? [])}
        {list('지켜볼 변수', (s.moderator.watch ?? []).map((w) => w.variable))}
      </div>
      <small className="dim">
        모델 {s.model}, 근거 없는 숫자 {s.numbersUnsupported}/{s.numbersTotal}, 잘못된 인용 {s.invalidCitations}건, {(s.elapsedMs / 1000).toFixed(1)}초
      </small>
    </div>
  )
}

const CSS = `
.mlx { --mlx-bg:#0A1124; --mlx-panel:#0F1A33; --mlx-line:#1C2A4D; --mlx-muted:#8592B5; --mlx-accent:#3B82F6;
  min-height:100vh; background:radial-gradient(1200px 500px at 70% -10%, #13275A 0%, transparent 60%), var(--mlx-bg); color:#E8EDFA; }
.mlx-shell { max-width:1480px; margin:0 auto; padding:0 24px; display:grid; grid-template-columns:216px minmax(0, 1fr); gap:22px; align-items:start; }
.mlx-wrap { display:grid; gap:18px; min-width:0; }
.mlx [id^="mlx-"] { scroll-margin-top:72px; }

.mlx-side { position:sticky; top:68px; display:grid; gap:18px; padding:18px 12px; background:var(--mlx-panel); border:1px solid var(--mlx-line);
  border-radius:16px; max-height:calc(100vh - 92px); overflow:auto; }
.mlx-side-brand { display:grid; gap:2px; padding:0 8px; }
.mlx-side-brand b { font-size:20px; font-weight:800; letter-spacing:-0.4px; }
.mlx-side-brand small { font-size:11px; color:var(--mlx-muted); }
.mlx-side-nav { display:grid; gap:4px; }
.mlx-side-nav a { display:flex; align-items:center; gap:10px; padding:10px 12px; border-radius:10px; color:#C9D3EE; text-decoration:none;
  font-size:14px; font-weight:600; white-space:nowrap; }
.mlx-side-nav a span { width:16px; text-align:center; color:var(--mlx-accent); }
.mlx-side-nav a em { margin-left:auto; font-style:normal; font-size:12px; color:var(--mlx-muted); font-variant-numeric:tabular-nums; }
.mlx-side-nav a:hover { background:rgba(59,130,246,.08); }
.mlx-side-nav a.on { background:var(--mlx-accent); color:#fff; }
.mlx-side-nav a.on span, .mlx-side-nav a.on em { color:#fff; }
.mlx-side-nav a:focus-visible, .mlx-side-dates button:focus-visible { outline:2px solid #7FB0FF; outline-offset:2px; }
.mlx-side-dates { display:grid; gap:2px; border-top:1px solid var(--mlx-line); padding-top:14px; }
.mlx-side-dates h3 { margin:0 8px 6px; font-size:12px; color:var(--mlx-muted); font-weight:600; }
.mlx-side-dates p { margin:0 8px; font-size:12px; color:var(--mlx-muted); }
.mlx-side-dates button { display:flex; justify-content:space-between; align-items:center; padding:7px 12px; border-radius:8px; border:none;
  background:none; color:#C9D3EE; font:inherit; font-size:13px; cursor:pointer; font-variant-numeric:tabular-nums; }
.mlx-side-dates button.on { background:#16254A; color:#fff; font-weight:700; }
.mlx-side-dates i { width:7px; height:7px; border-radius:7px; }
.mlx-side-select { display:none; }
.mlx-side-select select { appearance:none; background:rgba(10,17,36,.7); color:#E8EDFA; border:1px solid var(--mlx-line); border-radius:999px;
  padding:7px 12px; font-size:12px; font-weight:600; }
.mlx-side-home { justify-self:start; margin-left:4px; }
.mlx .num { font-variant-numeric: tabular-nums; }
.mlx .dim { color:var(--mlx-muted); }
.mlx-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); }

.mlx-hero { position:relative; overflow:hidden; border:1px solid var(--mlx-line); border-radius:20px; padding:28px 28px 22px;
  background:linear-gradient(180deg, #0F1D40 0%, #0B1430 100%); }
.mlx-candles { position:absolute; right:0; top:0; width:62%; height:150px; opacity:.55; pointer-events:none; }
.mlx-hero-top { position:relative; display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; margin-bottom:22px; }
.mlx-hero h1 { margin:0; font-size:32px; font-weight:800; letter-spacing:-0.8px; }
.mlx-hero p { margin:6px 0 0; color:#AAB6D6; font-size:14px; max-width:56ch; line-height:1.6; }
.mlx-hero-ctrl { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.mlx-pill { display:inline-flex; align-items:center; gap:7px; padding:7px 12px; border-radius:999px; font-size:12px; font-weight:600;
  background:rgba(10,17,36,.7); border:1px solid var(--mlx-line); }
.mlx-select select { appearance:none; background:rgba(10,17,36,.7); color:#E8EDFA; border:1px solid var(--mlx-line); border-radius:999px;
  padding:7px 14px; font-size:12px; font-weight:600; cursor:pointer; }
.mlx-btn { font-size:12px; font-weight:700; padding:7px 14px; border-radius:999px; border:1px solid var(--mlx-accent);
  background:var(--mlx-accent); color:#fff; cursor:pointer; }
.mlx-btn.ghost { background:transparent; border-color:var(--mlx-line); color:#C9D3EE; }
.mlx-btn:disabled { opacity:.6; cursor:wait; }
.mlx button:focus-visible, .mlx select:focus-visible { outline:2px solid #7FB0FF; outline-offset:2px; }

.mlx-stats { position:relative; display:grid; grid-template-columns:repeat(4, 1fr); gap:14px; }
.mlx-stat { display:grid; gap:4px; padding:16px 18px; border-radius:14px; background:rgba(9,16,34,.75); border:1px solid var(--mlx-line); min-width:0; }
.mlx-stat span { font-size:13px; color:#AAB6D6; font-weight:600; }
.mlx-stat strong { font-size:26px; font-weight:800; letter-spacing:-0.5px; font-variant-numeric:tabular-nums; }
.mlx-stat em { font-style:normal; font-size:12px; color:var(--mlx-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mlx-stat.accent { border-color:#2B4E9A; background:linear-gradient(180deg, rgba(59,130,246,.16), rgba(9,16,34,.75)); }
.mlx-stat.accent strong { color:var(--color-up); }

.mlx-grid { display:grid; grid-template-columns:minmax(300px, 5fr) 8fr; gap:18px; align-items:start; }
.mlx-col { display:grid; gap:18px; align-content:start; min-width:0; }
.mlx-panel { background:var(--mlx-panel); border:1px solid var(--mlx-line); border-radius:16px; padding:18px 18px 14px; min-width:0; }
.mlx-panel-head { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px; flex-wrap:wrap; }
.mlx-panel-head h2 { margin:0; font-size:16px; font-weight:700; display:flex; align-items:center; gap:8px; }
.mlx-panel-head h2 span { color:var(--mlx-accent); }
.mlx-panel-action { font-size:12px; color:var(--mlx-muted); }

.mlx-table { width:100%; border-collapse:collapse; }
.mlx-table th { text-align:left; font-size:12px; font-weight:600; color:var(--mlx-muted); padding:6px 8px; border-bottom:1px solid var(--mlx-line); white-space:nowrap; }
.mlx-table td { font-size:13px; padding:9px 8px; border-bottom:1px solid rgba(28,42,77,.6); white-space:nowrap; }
.mlx-table .r { text-align:right; }
.mlx-table td small { margin-left:6px; font-size:11px; color:var(--mlx-muted); }
.mlx-scroll { overflow-x:auto; }
.mlx-none { color:var(--mlx-muted); font-size:13px; padding:14px 4px; white-space:normal; }
.mlx-foot { margin:10px 2px 0; font-size:11px; color:var(--mlx-muted); line-height:1.6; }

.mlx-news { list-style:none; margin:0; padding:0; }
.mlx-news > li { border-bottom:1px solid rgba(28,42,77,.6); }
.mlx-news > li:last-child { border-bottom:none; }
.mlx-news-row { width:100%; display:grid; grid-template-columns:96px 1fr auto; gap:14px; align-items:center; padding:10px 4px;
  background:none; border:none; color:inherit; text-align:left; cursor:pointer; border-radius:10px; font:inherit; }
.mlx-news-row:hover { background:rgba(59,130,246,.06); }
.mlx-tile { display:grid; justify-items:center; gap:2px; padding:8px 4px; border-radius:10px;
  background:linear-gradient(160deg, #18294F, #0D1733); border:1px solid var(--mlx-line); }
.mlx-tile b { font-size:14px; letter-spacing:-0.2px; }
.mlx-news-body { display:grid; gap:3px; min-width:0; }
.mlx-news-title { font-size:14px; font-weight:700; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.mlx-news-text { font-size:12.5px; color:#AAB6D6; line-height:1.5; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.mlx-news-meta { display:grid; justify-items:end; gap:2px; }
.mlx-news-meta strong { font-size:18px; font-variant-numeric:tabular-nums; }
.mlx-news-meta small { font-size:11px; color:var(--mlx-muted); white-space:nowrap; }
.mlx-chip { font-size:11px; font-weight:700; padding:1px 8px; border-radius:999px; border:1px solid; }

.mlx-detail { padding:4px 4px 14px; display:grid; gap:12px; }
.mlx-analysts { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px; }
.mlx-analyst { background:#0B1430; border:1px solid var(--mlx-line); border-radius:12px; padding:10px 12px; }
.mlx-analyst b { font-size:13px; } .mlx-analyst small { display:block; font-size:11.5px; color:var(--mlx-muted); margin:2px 0 6px; }
.mlx-analyst p { margin:0 0 6px; font-size:12.5px; line-height:1.55; }
.mlx-lists { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px; }
.mlx-lists h3 { margin:0 0 4px; font-size:12px; color:#C9D3EE; }
.mlx-lists ul { margin:0; padding-left:18px; font-size:12.5px; line-height:1.55; }

.mlx-rows { list-style:none; margin:0; padding:0; }
.mlx-rows li { display:grid; grid-template-columns:1fr 44px 64px 66px; gap:8px; align-items:center; padding:10px 6px; font-size:13px;
  border-bottom:1px solid rgba(28,42,77,.6); }
.mlx-rows li.head { font-size:12px; color:var(--mlx-muted); font-weight:600; padding:6px; border-bottom-color:var(--mlx-line); }
.mlx-rows li span:not(:first-child) { text-align:right; }
.mlx-rows li.hl { background:rgba(59,130,246,.08); border-radius:8px; font-weight:700; }

.mlx-tabs { display:flex; gap:6px; }
.mlx-tabs button { font-size:12px; font-weight:600; padding:6px 12px; border-radius:8px; border:1px solid var(--mlx-line);
  background:transparent; color:#AAB6D6; cursor:pointer; }
.mlx-tabs button.on { background:var(--mlx-accent); border-color:var(--mlx-accent); color:#fff; }

.mlx-empty { padding:40px 20px; text-align:center; color:var(--mlx-muted); border:1px dashed var(--mlx-line); border-radius:16px; }
.mlx-log summary { cursor:pointer; font-size:12px; color:var(--mlx-muted); }
.mlx-log pre { font-size:11px; white-space:pre-wrap; color:var(--mlx-muted); background:var(--mlx-panel); border:1px solid var(--mlx-line);
  border-radius:12px; padding:12px; margin:8px 0 0; }
.mlx-legal { margin:0; font-size:11px; color:#5F6B8F; }

@media (max-width: 1180px) {
  .mlx-grid { grid-template-columns:1fr; }
  .mlx-col { display:contents; }
  .mlx-grid .a { order:1; } .mlx-grid .b { order:2; } .mlx-grid .d { order:3; } .mlx-grid .c { order:4; }
}
@media (max-width: 1000px) {
  .mlx-shell { grid-template-columns:1fr; gap:14px; }
  .mlx-side { top:48px; z-index:5; display:flex; align-items:center; gap:8px; padding:8px; border-radius:12px; max-height:none;
    overflow-x:auto; background:rgba(15,26,51,.95); backdrop-filter:blur(6px); }
  .mlx-side-brand, .mlx-side-dates, .mlx-side-home { display:none; }
  .mlx-side-nav { display:flex; gap:4px; }
  .mlx-side-nav a { padding:7px 10px; font-size:13px; }
  .mlx-side-select { display:block; flex:none; }
  .mlx [id^="mlx-"] { scroll-margin-top:110px; }
  .mlx-stats { grid-template-columns:repeat(2, 1fr); }
  .mlx-candles { width:100%; opacity:.3; }
}
@media (max-width: 560px) {
  .mlx-shell { padding:0 12px; }
  .mlx-hero { padding:20px 16px 16px; }
  .mlx-hero h1 { font-size:26px; }
  .mlx-news-row { grid-template-columns:76px 1fr auto; gap:10px; }
  .mlx-tabs button { padding:6px 8px; }
}
`

export default function Page() {
  return (
    <AdminGuard>
      <Suspense fallback={null}><MlDaily /></Suspense>
    </AdminGuard>
  )
}
