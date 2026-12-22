'use client'
/**
 * 관리자 전용: 종합 분석 — 딥러닝 예측 × 가상 분석가 토론 × 진입 판단 일일 기록.
 *
 *   위    : 실행 날짜 탭, 오늘의 결론 한 문장, 지금 진입 / 대기 / 비추천 비율 띠
 *   가운데: 결정 표 — 토론한 종목과 지금 진입 종목을 한 줄씩. 줄을 누르면 그 자리에서
 *           사회자 요약 · 분석가 의견 · 30거래일 종가 · 판정 근거가 펼쳐진다.
 *   그 아래: 전체 순위(접힘), 누적 성적표 | 실행 로그
 */
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import AdminGuard from '@/components/AdminGuard'
import { HEADER_H, BOTTOM_NAV_H } from '@/components/ui'
import { VERDICT_LABEL, type Verdict } from '@/lib/pipeline/verdict'
import { MIN_DAYS, COST, type ScoreLine } from '@/lib/pipeline/scorecard'
import { FORWARD_TEST, judge } from '@/lib/pipeline/forwardTest'

type Run = { date: string; status: string; step: string; startedAt: string; finishedAt: string | null; mailSentAt: string | null }
type Line = ScoreLine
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
type Day = {
  run: (Run & { log: string[]; progress: Record<string, unknown> }) | null
  predictions: Pred[]; candidates: Cand[]; summaries: Summary[]; opinions: Opinion[]; outcomes: Outcome[]
  spark?: Record<string, number[]>
}

const ANALYSTS: [string, string][] = [['growth', '성장주 발굴가'], ['value', '가치투자자'], ['macro', '매크로 전략가'], ['risk', '리스크 관리자']]
const ANALYST = Object.fromEntries(ANALYSTS) as Record<string, string>
const STATUS: Record<string, [string, string]> = {
  done: ['완료', '#3FB68B'], running: ['진행 중', '#E5B045'], pending: ['대기', '#8892A6'],
  holiday: ['휴장', '#8892A6'], error: ['오류', '#F2545B'],
}
const STEP: Record<string, string> = { prices: '가격 받는 중', predict: '예측', mail: '판정·메일', done: '끝' }
const LABEL: Record<number, string> = { 1: '목표가 먼저', 0: '시간 초과', [-1]: '손절가 먼저' }
const V_COLOR: Record<Verdict, string> = { enter: 'var(--color-up)', wait: 'var(--mlb-muted)', avoid: 'var(--color-down)' }
const V_ORDER: Record<string, number> = { enter: 0, wait: 1, avoid: 2 }
const WEEK = ['일', '월', '화', '수', '목', '금', '토']

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '—' : `${(x * 100).toFixed(d)}%`)
const sgn = (x: number) => `${x > 0 ? '+' : ''}${x}`
const tone = (x: number | null | undefined) => {
  if (x == null || x === 0) return 'var(--mlb-muted)'
  return x > 0 ? 'var(--color-up)' : 'var(--color-down)'
}
const stanceColor = (s: string) => {
  if (s === '매수') return 'var(--color-up)'
  if (s === '매도') return 'var(--color-down)'
  return 'var(--mlb-muted)'
}
const dayOf = (d: string) => new Date(`${d}T00:00:00Z`)
const shortDate = (d: string) => { const x = dayOf(d); return `${x.getUTCMonth() + 1}/${x.getUTCDate()} ${WEEK[x.getUTCDay()]}` }
const longDate = (d: string) => { const x = dayOf(d); return `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일` }
const NUM_WORD = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']

/** 펼친 줄의 30거래일 종가 (면적 채움) */
function Chart({ data }: Readonly<{ data?: number[] }>) {
  if (!data || data.length < 2) return <p className="mlb-dim">가격 기록이 없습니다.</p>
  const W = 400, H = 120
  const lo = Math.min(...data), hi = Math.max(...data), span = hi - lo || 1
  const pts = data.map((v, i) => [(i / (data.length - 1)) * W, H - 4 - ((v - lo) / span) * (H - 8)])
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const first = data[0], last = data[data.length - 1]
  const c = last >= first ? 'var(--color-up)' : 'var(--color-down)'
  const chg = (last / first - 1) * 100
  return (
    <>
      <svg className="mlb-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
        aria-label={`최근 30거래일 종가 ${first.toFixed(1)}에서 ${last.toFixed(1)}, ${chg.toFixed(1)}%`}>
        <path d={`${d} L${W} ${H} L0 ${H}Z`} fill={c} opacity=".08" />
        <path d={d} fill="none" stroke={c} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <small className="mlb-dim num">{first.toFixed(1)} → {last.toFixed(1)}, {chg >= 0 ? '+' : ''}{chg.toFixed(1)}%</small>
    </>
  )
}

type Tab = 'all' | 'enter' | 'avoid' | 'hold'
const TABS: [Tab, string][] = [['all', '전체'], ['enter', '지금 진입'], ['avoid', '비추천'], ['hold', '판단 보류']]

function MlDaily() {
  const router = useRouter()
  const params = useSearchParams()
  const [runs, setRuns] = useState<Run[]>([])
  const [card, setCard] = useState<Line[]>([])
  const [resolved, setResolved] = useState(0)
  // 날짜 목록 상태: 받기 전에는 '기록 없음' 문구를 띄우지 않는다
  const [listState, setListState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [day, setDay] = useState<Day | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const [tab, setTab] = useState<Tab>('all')
  const [busy, setBusy] = useState(false)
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
  const outc = useMemo(() => new Map((day?.outcomes ?? []).map((o) => [o.ticker, o])), [day])
  const cand = useMemo(() => new Map((day?.candidates ?? []).map((c) => [c.ticker, c])), [day])
  const preds = useMemo(() => day?.predictions ?? [], [day])
  const ranked = preds.filter((p) => !p.hold)
  const rankOf = new Map(ranked.map((p, i) => [p.ticker, i + 1]))
  const holds = preds.filter((p) => p.hold)
  const count = { enter: 0, wait: 0, avoid: 0 }
  for (const p of preds) if (p.verdict && p.verdict in count) count[p.verdict as Verdict]++
  const enters = preds.filter((p) => p.verdict === 'enter')
  const halluc = day?.summaries.length ? day.summaries.reduce((s, x) => s + x.hallucinationRate, 0) / day.summaries.length : null

  // 결정 표: 토론한 종목 + 토론 없이 지금 진입이 된 종목. 판정 순, 같은 판정은 상승 확률 순.
  const rows = useMemo(() => {
    const ts = new Set([...(day?.candidates ?? []).map((c) => c.ticker), ...preds.filter((p) => p.verdict === 'enter').map((p) => p.ticker)])
    return preds.filter((p) => ts.has(p.ticker))
      .sort((a, b) => (V_ORDER[a.verdict ?? ''] ?? 3) - (V_ORDER[b.verdict ?? ''] ?? 3) || b.pUp - a.pUp)
  }, [day, preds])
  // 날짜가 바뀌면 첫 줄만 펼친다
  useEffect(() => { setOpen(new Set(rows[0] ? [rows[0].ticker] : [])) }, [rows])
  const toggle = (t: string) => setOpen((s) => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n })

  // 발굴(오늘의 추천) 미국 종목: 모델 대상 안은 예측과 함께, 밖은 이름만
  const prog = (day?.run?.progress ?? {}) as { discover?: string[]; discoverOut?: string[]; discoverDate?: string }
  const predOf = new Map(preds.map((p) => [p.ticker, p]))
  const discRows = (prog.discover ?? []).map((t) => predOf.get(t)).filter((p): p is Pred => !!p)
    .sort((a, b) => (V_ORDER[a.verdict ?? ''] ?? 3) - (V_ORDER[b.verdict ?? ''] ?? 3) || b.pUp - a.pUp)
  const discOut = prog.discoverOut ?? []

  const listRows: Pred[] = {
    all: ranked,
    enter: enters,
    avoid: preds.filter((p) => p.verdict === 'avoid'),
    hold: holds,
  }[tab]

  // 판정이 나오기 전(또는 발굴 토론이 남은 중간 판정)을 '없음' 결론으로 보이지 않게 한다
  const unfinished = !!day?.run && day.run.status !== 'done' && day.run.status !== 'holiday'
  const judged = preds.some((p) => p.verdict)
  const debated = `토론 ${day?.summaries.length ?? 0}/${day?.candidates.length ?? 0}`
  const note = !unfinished ? '상승 확률 상위 20% 안에 들고, 토론 찬성이나 상승 추세가 받쳐 주며, 토론에서 반대가 나오지 않은 종목입니다. 나머지는 조건이 하나 이상 빠져 대기나 비추천으로 남았습니다.'
    : judged ? `기술적 분석 추천 종목의 토론이 아직 남아 있습니다 (${debated}). 다 끝나면 판정이 바뀔 수 있습니다.`
      : '딥러닝 상위와 무작위 종목의 토론이 끝나면 판정이 나옵니다. 예약 실행이 한 시간마다 남은 일을 이어서 합니다.'

  const lead = (() => {
    if (!day) return null
    if (day.run?.status === 'holiday') return <>휴장일이라 분석하지 않았습니다.</>
    if (unfinished && !judged) return <>아직 분석 중입니다{day.run?.step === 'debate' ? ` (${debated})` : ''}.</>
    if (unfinished && !enters.length) return <>중간 판정으로는 진입 조건을 모두 갖춘 종목이 없습니다.</>
    if (!enters.length) return <>오늘은 진입 조건을 모두 갖춘 종목이 없습니다.</>
    const n = enters.length
    return <>{unfinished ? '중간 판정으로 ' : '오늘 '}들어갈 만한 종목은 <span className="mlb-hot">{enters.map((p) => p.ticker).join(', ')}</span>{n <= 10 ? ` ${NUM_WORD[n]} 개` : ` ${n}개`}입니다.</>
  })()

  return (
    <div className="mlb" style={{ paddingTop: HEADER_H + 36, paddingBottom: BOTTOM_NAV_H + 48 }}>
      <style>{CSS}</style>
      <div className="mlb-wrap">
        {/* ── 날짜 탭 ── */}
        <div className="mlb-top">
          <b>종합 분석, 관리자 전용</b>
          <nav className="mlb-dates" aria-label="실행 날짜">
            {listState === 'loading' && <span className="mlb-dim">불러오는 중</span>}
            {listState === 'error' && <span className="mlb-dim">날짜 목록을 불러오지 못했습니다</span>}
            {runs.map((r) => {
              const [label, c] = STATUS[r.status] ?? [r.status, '#8892A6']
              return (
                <button key={r.date} type="button" className={r.date === date ? 'on' : ''} aria-current={r.date === date ? 'date' : undefined}
                  title={`${r.date} ${label}`} onClick={() => router.push(`/admin/ml?date=${r.date}`)}>
                  <i style={{ background: c }} />{shortDate(r.date)}
                </button>
              )
            })}
          </nav>
        </div>

        {!date && listState === 'loading' && <div className="mlb-empty">실행 기록을 불러오는 중입니다.</div>}
        {!date && listState === 'error' && <div className="mlb-empty">실행 기록을 불러오지 못했습니다. 새로고침해 보세요.</div>}
        {!date && listState === 'ok' && <div className="mlb-empty">첫 실행을 기다리는 중입니다. 평일 미국 장 마감 뒤(KST 07:10부터) 자동으로 시작됩니다.</div>}
        {date && !day && <div className="mlb-empty">{longDate(date)} 기록을 불러오는 중입니다.</div>}

        {date && day && (
          <>
            {/* ── 결론 ── */}
            <header className="mlb-lead">
              <div>
                <h1>{lead}</h1>
                {day.run?.status !== 'holiday' && <p>{note}</p>}
              </div>
              <div className="mlb-side">
                <span>{longDate(date)} 장 마감 기준{day.run?.mailSentAt ? ', 메일 보냄' : ''}</span>
                {day.run && day.run.status !== 'done' && (
                  <span style={{ color: (STATUS[day.run.status] ?? ['', '#8892A6'])[1] }}>
                    {(STATUS[day.run.status] ?? [day.run.status])[0]}{unfinished && ` (${day.run.step === 'debate' ? debated : STEP[day.run.step] ?? day.run.step})`}
                  </span>
                )}
                <span>판단 보류 <b>{holds.length ? holds.map((h) => h.ticker).join(', ') : '없음'}</b></span>
                <span>평균 환각률 <b className="num">{pct(halluc)}</b></span>
                {day.run && day.run.status !== 'done' && day.run.status !== 'holiday' && (
                  <button type="button" className="mlb-btn" onClick={resume} disabled={busy}>{busy ? '실행 중…' : '이어서 실행'}</button>
                )}
              </div>
            </header>

            {judged && (
              <div className="mlb-split-wrap">
                <div className="mlb-split" aria-hidden="true">
                  <i style={{ flex: count.enter, background: 'var(--color-up)' }} />
                  <i style={{ flex: count.wait, background: '#3A4356' }} />
                  <i style={{ flex: count.avoid, background: 'var(--color-down)' }} />
                </div>
                <div className="mlb-split-l">
                  <span><b className="num">{count.enter}</b>지금 진입</span>
                  <span><b className="num">{count.wait}</b>대기</span>
                  <span><b className="num">{count.avoid}</b>비추천</span>
                </div>
              </div>
            )}

            {/* ── 결정 표 ── */}
            <section className="mlb-tbl" aria-label="토론한 종목과 지금 진입 종목">
              <div className="mlb-h" aria-hidden="true">
                <span /><span>종목</span><span>판정</span><span>한 줄 요약</span><span className="r">상승 확률</span><span className="r">토론</span><span className="r">분석가 4명</span>
              </div>
              {rows.length === 0 && <p className="mlb-none">토론한 종목이 아직 없습니다.</p>}
              {rows.map((p) => {
                const s = sum.get(p.ticker); const c = cand.get(p.ticker); const o = outc.get(p.ticker)
                const v = p.verdict as Verdict | undefined
                const isOpen = open.has(p.ticker)
                const r2 = ANALYSTS.map(([a]) => (day.opinions ?? []).find((x) => x.ticker === p.ticker && x.analyst === a && x.round === 2))
                const why = s?.moderator.summary ?? (p.verdictReasons ?? []).join(', ')
                const src = !c ? '토론 없이 추세로 진입'
                  : c.source === 'dl_top' ? `딥러닝 ${c.rank}위로 토론` : c.source === 'discover' ? '기술적 분석 추천으로 토론' : '무작위 표본으로 토론'
                return (
                  <div key={p.ticker} className="mlb-item">
                    <button type="button" className="mlb-tr" aria-expanded={isOpen} aria-controls={`mlb-ex-${p.ticker}`} onClick={() => toggle(p.ticker)}>
                      <svg className="mlb-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <span className="mlb-tk"><b>{p.ticker}</b><small>{src}</small></span>
                      <span className="mlb-vd" style={{ color: v ? V_COLOR[v] : undefined }}>
                        <i style={{ background: v ? V_COLOR[v] : 'var(--mlb-muted)' }} />{v ? VERDICT_LABEL[v] : '—'}
                      </span>
                      <span className="mlb-why">{why}</span>
                      <span className="mlb-pr num"><b>{pct(p.pUp, 0)}</b><small>{rankOf.get(p.ticker) ?? '—'}위 / {ranked.length}</small></span>
                      <span className="mlb-sc num" style={{ color: tone(s?.score) }}>{s ? sgn(s.score) : '—'}</span>
                      <span className="mlb-votes" aria-label={r2.map((x, i) => `${ANALYSTS[i][1]} ${x?.stance ?? '없음'}`).join(', ')}>
                        {r2.map((x, i) => (
                          <i key={ANALYSTS[i][0]} className={x?.stance === '매수' ? 'buy' : x?.stance === '매도' ? 'sell' : ''}>{x?.stance?.slice(0, 1) ?? '·'}</i>
                        ))}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="mlb-ex" id={`mlb-ex-${p.ticker}`}>
                        <div>
                          {s && <><h4>사회자 요약</h4><p>{s.moderator.summary}</p></>}
                          {s && (
                            <>
                              <h4>분석가 의견 (1차 → 2차 토론, 확신도 5점 만점)</h4>
                              <ul className="mlb-an">
                                {ANALYSTS.map(([a, name]) => {
                                  const o1 = day.opinions.find((x) => x.ticker === p.ticker && x.analyst === a && x.round === 1)
                                  const o2 = day.opinions.find((x) => x.ticker === p.ticker && x.analyst === a && x.round === 2)
                                  const fin = o2 ?? o1
                                  return (
                                    <li key={a}>
                                      <span className="who">{name}</span>
                                      <b style={{ color: fin ? stanceColor(fin.stance) : undefined }}>{fin?.stance ?? '—'}</b>
                                      <span className="mlb-dim">
                                        {o1 && o2 && o1.stance !== o2.stance ? `${o1.stance}에서 바꿈, ` : ''}확신도 {fin?.confidence ?? '—'}
                                        {o2?.payload.target ? `, ${ANALYST[o2.payload.target] ?? o2.payload.target} 반박` : ''}
                                      </span>
                                      {o1?.payload.thesis && <p>{o1.payload.thesis}</p>}
                                    </li>
                                  )
                                })}
                              </ul>
                            </>
                          )}
                          {s && s.moderator.disputes?.length > 0 && (
                            <><h4>쟁점</h4><ul className="mlb-bul">{s.moderator.disputes.map((x) => <li key={x}>{x}</li>)}</ul></>
                          )}
                        </div>
                        <div>
                          <h4>최근 30거래일 종가</h4>
                          <Chart data={day.spark?.[p.ticker]} />
                          <div className="mlb-levels">
                            <div>토론 점수<b className="num" style={{ color: tone(s?.score) }}>{s ? sgn(s.score) : '토론 안 함'}</b></div>
                            <div>상승 확률<b className="num">{pct(p.pUp, 0)}</b></div>
                            <div>10거래일 결과<b>{o ? `${LABEL[o.label]} ${pct(o.exitReturn, 1)}` : '대기'}</b></div>
                          </div>
                          <h4>판정 근거</h4>
                          <ul className="mlb-bul">{(p.verdictReasons ?? []).map((x) => <li key={x}>{x}</li>)}</ul>
                          {v === 'enter' && <p className="mlb-note">종목 화면에서는 현재가로 다시 판단합니다. 1차 진입가보다 1% 넘게 위면 대기로 바뀝니다.</p>}
                          {s && (
                            <p className="mlb-note">
                              모델 {s.model}, 근거 없는 숫자 {s.numbersUnsupported}/{s.numbersTotal}, 잘못된 인용 {s.invalidCitations}건, {(s.elapsedMs / 1000).toFixed(1)}초
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}

              <div className="mlb-rest">
                <span>토론하지 않은 {Math.max(0, preds.length - rows.length)}종목은 상승 확률 순위로만 판정했습니다.</span>
                <button type="button" className="mlb-btn ghost" aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}>
                  {showAll ? '전체 순위 접기' : '전체 순위 보기'}
                </button>
              </div>
            </section>

            {/* ── 기술적 분석 추천 종목 ── */}
            {(discRows.length > 0 || discOut.length > 0) && (
              <section className="mlb-all" aria-labelledby="mlb-disc-h">
                <h3 id="mlb-disc-h" className="mlb-disc-h">
                  기술적 분석 추천 미국 종목{prog.discoverDate ? <small> {prog.discoverDate} 추천 기준</small> : null}
                </h3>
                {discRows.length > 0 && (
                  <div className="mlb-scroll">
                    <table>
                      <thead><tr><th>종목</th><th>판정</th><th className="r">순위</th><th className="r">상승</th><th className="r">토론</th><th>추세</th><th className="r">결과</th></tr></thead>
                      <tbody>
                        {discRows.map((p) => {
                          const o = outc.get(p.ticker); const v = p.verdict as Verdict | undefined; const s = sum.get(p.ticker)
                          return (
                            <tr key={p.ticker}>
                              <td><b>{p.ticker}</b>{p.hold && p.holdReason && <small> {p.holdReason}</small>}</td>
                              <td style={{ color: v ? V_COLOR[v] : undefined }}>{v ? VERDICT_LABEL[v] : '—'}</td>
                              <td className="r num mlb-dim">{rankOf.get(p.ticker) ?? '—'}</td>
                              <td className="r num">{pct(p.pUp)}</td>
                              <td className="r num" style={{ color: s ? tone(s.score) : undefined }}>{s ? sgn(s.score) : <span className="mlb-dim">안 함</span>}</td>
                              <td className="mlb-dim">{p.adxRule ? 'ADX 상승' : ''}</td>
                              <td className="r mlb-dim">{o ? `${LABEL[o.label]} ${pct(o.exitReturn, 1)}` : '대기'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {discOut.length > 0 && <p className="mlb-note">모델 대상(S&amp;P 100 + ETF) 밖이라 판정하지 않은 종목: {discOut.join(', ')}</p>}
              </section>
            )}

            {/* ── 전체 순위 ── */}
            {showAll && (
              <section className="mlb-all" aria-label="전체 순위">
                <div className="mlb-tabs" role="tablist" aria-label="전체 순위 목록">
                  {TABS.map(([k, label]) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
                  ))}
                </div>
                <div className="mlb-scroll">
                  <table>
                    <thead><tr><th className="r">순위</th><th>종목</th><th>판정</th><th className="r">상승</th><th className="r">시간 초과</th><th className="r">하락</th><th>추세</th><th className="r">결과</th></tr></thead>
                    <tbody>
                      {listRows.length === 0 && <tr><td colSpan={8} className="mlb-none">해당하는 종목이 없습니다.</td></tr>}
                      {listRows.map((p) => {
                        const o = outc.get(p.ticker); const v = p.verdict as Verdict | undefined
                        return (
                          <tr key={p.ticker}>
                            <td className="r num mlb-dim">{rankOf.get(p.ticker) ?? '—'}</td>
                            <td><b>{p.ticker}</b>{p.hold && p.holdReason && <small> {p.holdReason}</small>}</td>
                            <td style={{ color: v ? V_COLOR[v] : undefined }}>{v ? VERDICT_LABEL[v] : '—'}</td>
                            <td className="r num">{pct(p.pUp)}</td>
                            <td className="r num mlb-dim">{pct(p.pFlat)}</td>
                            <td className="r num mlb-dim">{pct(p.pDown)}</td>
                            <td className="mlb-dim">{p.adxRule ? 'ADX 상승' : ''}</td>
                            <td className="r mlb-dim">{o ? `${LABEL[o.label]} ${pct(o.exitReturn, 1)}` : '대기'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* ── 성적표 · 로그 ── */}
            <section className="mlb-fwd" aria-labelledby="mlb-score-h">
              <div className="mlb-fwd-h">
                <h2 id="mlb-score-h">포워드 테스트 성적표</h2>
                <span>{FORWARD_TEST.start} 시작, {FORWARD_TEST.decideOn} 판정 예정. 거래일 {Math.max(0, ...card.map((l) => l.days))}일 / {MIN_DAYS}일 쌓임</span>
              </div>
              {resolved === 0 ? (
                <p className="mlb-dim">아직 결과가 나온 예측이 없습니다. 각 예측은 10거래일이 지나면 목표가와 손절선 중 어디에 먼저 닿았는지로 채점됩니다. 첫 결과는 시작일로부터 10거래일 뒤에 나옵니다.</p>
              ) : (
                <div className="mlb-scroll" style={{ maxHeight: 'none' }}>
                  <table className="mlb-score">
                    <thead><tr>
                      <th>비교 대상</th><th className="r">건수 (일수)</th><th className="r">목표 먼저</th><th className="r">95% 구간</th>
                      <th className="r">같은 날 전체 대비</th><th className="r">평균 (비용 후)</th><th className="r">판정</th>
                    </tr></thead>
                    <tbody>{card.map((l) => (
                      <tr key={l.key} className={l.key === 'verdict_enter' ? 'hl' : l.key === 'all' ? 'base' : ''}>
                        <td>{l.name}</td>
                        <td className="r num">{l.n} <small>({l.days}일)</small></td>
                        <td className="r num">{pct(l.hitRate, 0)}</td>
                        <td className="r num"><small>{l.ci ? `${pct(l.ci[0], 0)}~${pct(l.ci[1], 0)}` : '—'}</small></td>
                        <td className="r num" style={{ color: tone(l.key === 'all' ? null : l.excessHit) }}>{l.key === 'all' || l.excessHit == null ? '—' : `${l.excessHit > 0 ? '+' : ''}${(l.excessHit * 100).toFixed(1)}%p`}</td>
                        <td className="r num" style={{ color: tone(l.netReturn) }}>{l.netReturn == null ? '—' : `${l.netReturn > 0 ? '+' : ''}${(l.netReturn * 100).toFixed(2)}%`}</td>
                        <td className="r"><small>{judge(l, card.find((x) => x.key === 'spy')) ?? ''}</small></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              <p className="mlb-note">
                예측일 종가에 사서 10거래일 안에 +2ATR(목표)와 −1ATR(손절) 중 먼저 닿은 쪽으로 셉니다. &lsquo;같은 날 전체 대비&rsquo;는 같은 날 113종목 평균의 목표 먼저 비율을 뺀 값이라 시장 분위기를 걷어 냅니다.
                평균은 왕복 비용 {(COST * 100).toFixed(1)}%를 뺀 값입니다. 백테스트(2019~2026)에서 딥러닝 매수 신호의 목표 먼저 비율은 36.1%, 매일 전부 매수는 31.3%였습니다.
                {' '}판정 기준: {FORWARD_TEST.rule}
              </p>
            </section>

            <div className="mlb-foot">
              <section aria-labelledby="mlb-log-h">
                <h2 id="mlb-log-h">실행 로그</h2>
                {day.run ? (
                  <details className="mlb-log">
                    <summary>{(STATUS[day.run.status] ?? [day.run.status])[0]}, 단계 {day.run.step}, 로그 {(day.run.log ?? []).length}줄</summary>
                    <pre>{(day.run.log ?? []).join('\n')}</pre>
                  </details>
                ) : <p className="mlb-dim">실행 기록이 없습니다.</p>}
              </section>
            </div>
          </>
        )}
        <p className="mlb-legal">투자 판단의 책임은 본인에게 있습니다. 가격 데이터는 Tiingo(개인 내부 사용 한정), 분석가는 가상 인물이며 실제 인물의 의견이 아닙니다.</p>
      </div>
    </div>
  )
}

const CSS = `
.mlb { --mlb-bg:#0D121C; --mlb-surf:#131A27; --mlb-surf2:#182131; --mlb-line:#222B3B; --mlb-text:#E7EBF3; --mlb-sub:#C3CAD7;
  --mlb-muted:#8892A6; --mlb-faint:#5C6578;
  min-height:100vh; background:var(--mlb-bg); color:var(--mlb-text); }
.mlb-wrap { max-width:1080px; margin:0 auto; padding:0 24px; }
.mlb .num { font-variant-numeric:tabular-nums; }
.mlb .r { text-align:right; }
.mlb-dim { color:var(--mlb-muted); }
.mlb button { font:inherit; color:inherit; background:none; border:0; cursor:pointer; }
.mlb button:focus-visible { outline:2px solid #4A86F0; outline-offset:2px; border-radius:6px; }

.mlb-top { display:flex; justify-content:space-between; align-items:center; gap:16px; padding:0 0 6px; }
.mlb-top > b { font-size:13px; font-weight:400; color:var(--mlb-muted); flex:none; }
.mlb-dates { display:flex; gap:2px; padding:2px; overflow-x:auto; font-size:13px; background:var(--mlb-bg); border:1px solid var(--mlb-line); border-radius:8px; }
.mlb-dates button { display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:6px; color:var(--mlb-muted); white-space:nowrap; }
.mlb-dates button:hover { color:var(--mlb-text); }
.mlb-dates button.on { background:var(--mlb-surf2); color:var(--mlb-text); font-weight:600; }
.mlb-dates i { width:6px; height:6px; border-radius:50%; }

.mlb-lead { display:grid; grid-template-columns:1fr auto; gap:32px; align-items:end; padding:4px 0 24px; }
.mlb-lead h1 { margin:0; font-size:26px; font-weight:700; letter-spacing:-0.015em; line-height:1.3; }
.mlb-hot { color:var(--color-up); }
.mlb-lead p { margin:10px 0 0; font-size:14px; color:var(--mlb-muted); max-width:620px; line-height:1.6; }
.mlb-side { display:flex; flex-direction:column; align-items:flex-end; gap:6px; font-size:13px; color:var(--mlb-muted); text-align:right; }
.mlb-side b { color:var(--mlb-text); font-weight:600; }
.mlb-btn { font-size:13px; font-weight:600; padding:7px 14px; border-radius:8px; background:#2F6FE0 !important; color:#fff !important; }
.mlb-btn.ghost { background:var(--mlb-surf2) !important; color:var(--mlb-text) !important; font-weight:500; }
.mlb-btn:disabled { opacity:.6; cursor:wait; }

.mlb-split-wrap { margin-bottom:28px; }
.mlb-split { display:flex; height:10px; border-radius:5px; overflow:hidden; gap:2px; margin-bottom:8px; }
.mlb-split i { display:block; height:100%; min-width:2px; }
.mlb-split-l { display:flex; justify-content:space-between; font-size:12px; color:var(--mlb-muted); }
.mlb-split-l b { color:var(--mlb-text); font-weight:600; margin-right:4px; }

.mlb-tbl { border:1px solid var(--mlb-line); border-radius:12px; overflow:hidden; background:var(--mlb-surf); }
.mlb-tbl > .mlb-item:last-child, .mlb-tbl > .mlb-rest:last-child { border-bottom:0; }
.mlb-h, .mlb-tr { display:grid; grid-template-columns:20px 170px 92px minmax(0,1fr) 96px 52px 116px; align-items:center; gap:16px; padding:0 12px; }
.mlb-h { font-size:12px; color:var(--mlb-muted); height:38px; border-bottom:1px solid var(--mlb-line); }
.mlb-item { border-bottom:1px solid var(--mlb-line); }
.mlb-tr { width:100%; min-height:58px; text-align:left; font-size:14px; }
.mlb-tr:hover { background:rgba(255,255,255,.02); }
.mlb-tr[aria-expanded="true"] { background:var(--mlb-surf2); }
.mlb-chev { width:14px; height:14px; color:var(--mlb-faint); transition:transform .15s; }
.mlb-tr[aria-expanded="true"] .mlb-chev { transform:rotate(90deg); }
.mlb-tk { min-width:0; }
.mlb-tk b { display:block; font-size:15px; font-weight:700; }
.mlb-tk small { display:block; font-size:12px; color:var(--mlb-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mlb-vd { display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:600; }
.mlb-vd i { width:8px; height:8px; border-radius:2px; }
.mlb-why { font-size:13px; color:var(--mlb-sub); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mlb-pr { text-align:right; } .mlb-pr b { font-weight:600; } .mlb-pr small { display:block; font-size:12px; color:var(--mlb-muted); }
.mlb-sc { text-align:right; font-weight:600; }
.mlb-votes { display:flex; justify-content:flex-end; gap:4px; }
.mlb-votes i { width:22px; height:22px; border-radius:5px; display:grid; place-items:center; font-size:11px; font-style:normal; font-weight:600;
  background:#1D2535; color:var(--mlb-muted); }
.mlb-votes i.buy { background:rgba(242,84,91,.16); color:var(--color-up); }
.mlb-votes i.sell { background:rgba(74,134,240,.16); color:var(--color-down); }

.mlb-ex { display:grid; grid-template-columns:1.15fr 1fr; gap:40px; background:var(--mlb-bg); border-top:1px solid var(--mlb-line); padding:4px 18px 24px 48px; }
.mlb-ex h4 { margin:18px 0 8px; font-size:12px; color:var(--mlb-muted); font-weight:500; }
.mlb-ex > div > p { margin:0; font-size:14px; line-height:1.65; color:var(--mlb-sub); max-width:62ch; }
.mlb-an { list-style:none; margin:0; padding:0; display:grid; gap:12px; }
.mlb-an li { display:grid; grid-template-columns:104px 40px 1fr; column-gap:12px; font-size:13px; color:var(--mlb-sub); align-items:baseline; }
.mlb-an li .who { color:var(--mlb-sub); }
.mlb-an li b { font-weight:600; }
.mlb-an li > span:last-of-type { font-size:12px; }
.mlb-an li p { grid-column:1 / -1; margin:4px 0 0; font-size:13px; line-height:1.6; color:var(--mlb-muted); }
.mlb-bul { margin:0; padding-left:18px; font-size:13px; line-height:1.6; color:var(--mlb-sub); }
.mlb-chart { width:100%; height:120px; display:block; }
.mlb-ex small { font-size:12px; }
.mlb-levels { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:var(--mlb-line); border-radius:10px; overflow:hidden; margin-top:14px; }
.mlb-levels div { background:var(--mlb-surf2); padding:10px 12px; font-size:12px; color:var(--mlb-muted); }
.mlb-levels b { display:block; margin-top:2px; font-size:15px; color:var(--mlb-text); font-weight:600; }
.mlb-note { margin:12px 0 0; font-size:12px; color:var(--mlb-faint); line-height:1.55; }

.mlb-rest { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:16px 12px; font-size:13px; color:var(--mlb-muted); border-bottom:1px solid var(--mlb-line); }
.mlb-disc-h { font-size:15px; font-weight:600; margin:0 0 10px; }
.mlb-disc-h small { font-weight:400; font-size:12px; color:var(--mlb-muted); margin-left:6px; }
.mlb-none { padding:20px 12px; color:var(--mlb-muted); font-size:13px; }

.mlb-all { padding:20px 0 8px; }
.mlb-tabs { display:inline-flex; gap:2px; padding:2px; margin-bottom:12px; background:var(--mlb-bg); border:1px solid var(--mlb-line); border-radius:8px; }
.mlb-tabs button { padding:5px 10px; border-radius:6px; font-size:13px; color:var(--mlb-muted); }
.mlb-tabs button.on { background:var(--mlb-surf2); color:var(--mlb-text); font-weight:600; }
.mlb-scroll { overflow:auto; max-height:520px; border:1px solid var(--mlb-line); border-radius:12px; background:var(--mlb-surf); }
.mlb table { width:100%; border-collapse:collapse; }
.mlb th { position:sticky; top:0; background:var(--mlb-surf); text-align:left; font-size:12px; font-weight:500; color:var(--mlb-muted);
  padding:8px 12px; border-bottom:1px solid var(--mlb-line); white-space:nowrap; }
.mlb td { font-size:13px; padding:8px 12px; border-bottom:1px solid var(--mlb-line); white-space:nowrap; }
.mlb td small { font-size:11px; color:var(--mlb-muted); }
.mlb th.r, .mlb td.r { text-align:right; }

.mlb-fwd { margin-top:48px; }
.mlb-fwd-h { display:flex; justify-content:space-between; align-items:baseline; gap:12px; flex-wrap:wrap; margin-bottom:12px; }
.mlb-fwd-h h2 { margin:0; font-size:15px; font-weight:600; }
.mlb-fwd-h span { font-size:13px; color:var(--mlb-muted); }
.mlb-fwd .mlb-score th, .mlb-fwd .mlb-score td { padding:8px 12px; }
.mlb-score tr.base td { color:var(--mlb-muted); }
.mlb-foot { display:grid; grid-template-columns:1fr; gap:48px; margin-top:36px; }
.mlb-foot h2 { margin:0 0 12px; font-size:15px; font-weight:600; }
.mlb-foot > section > p { margin:0; font-size:13px; line-height:1.6; }
.mlb-score th { background:transparent; position:static; padding:6px 0; }
.mlb-score td { padding:9px 0; }
.mlb-score tr.hl td { color:var(--mlb-text); font-weight:600; }
.mlb-log summary { cursor:pointer; font-size:13px; color:var(--mlb-sub); padding:9px 0; border-bottom:1px solid var(--mlb-line); }
.mlb-log pre { margin:8px 0 0; font-size:11px; white-space:pre-wrap; color:var(--mlb-muted); background:var(--mlb-surf); border-radius:10px; padding:12px; max-height:360px; overflow:auto; }
.mlb-empty { margin:40px 0; padding:40px 20px; text-align:center; color:var(--mlb-muted); border:1px dashed var(--mlb-line); border-radius:14px; }
.mlb-legal { margin:48px 0 0; font-size:12px; color:var(--mlb-faint); }

@media (max-width: 1060px) {
  .mlb-h, .mlb-tr { grid-template-columns:20px 140px 88px minmax(0,1fr) 88px 116px; }
  .mlb-h span:nth-child(6), .mlb-tr .mlb-sc { display:none; }
}
@media (max-width: 820px) {
  .mlb-wrap { padding:0 16px; }
  .mlb-lead { grid-template-columns:1fr; gap:16px; padding:24px 0 20px; }
  .mlb-lead h1 { font-size:26px; }
  .mlb-side { align-items:flex-start; text-align:left; }
  .mlb-h { display:none; }
  .mlb-tr { grid-template-columns:16px minmax(0,1fr) auto; row-gap:4px; padding:12px; }
  .mlb-tr .mlb-vd { grid-column:3; grid-row:1; }
  .mlb-tr .mlb-why { grid-column:2 / -1; white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
  .mlb-tr .mlb-pr, .mlb-tr .mlb-sc, .mlb-tr .mlb-votes { display:none; }
  .mlb-ex { grid-template-columns:1fr; gap:0; padding:4px 16px 24px; }
  .mlb-foot { grid-template-columns:1fr; gap:32px; }
  .mlb-rest { flex-direction:column; align-items:flex-start; }
}
@media (prefers-reduced-motion: reduce) { .mlb-chev { transition:none; } }
`

export default function Page() {
  return (
    <AdminGuard>
      <Suspense fallback={null}><MlDaily /></Suspense>
    </AdminGuard>
  )
}
