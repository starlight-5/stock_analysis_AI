'use client'
/**
 * 관리자 전용: 투자 대가 토론 × 딥러닝 일일 기록
 *   왼쪽: 최근 실행 날짜 목록 + 누적 성적표
 *   오른쪽: 선택한 날의 실행 로그, 토론 후보(점수·사회자 요약·분석가 의견), 예측 상위, 판단 보류
 */
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import AdminGuard from '@/components/AdminGuard'
import { Card, PageShell, Stat } from '@/components/ui'
import { VERDICT_LABEL, type Verdict } from '@/lib/pipeline/verdict'

type Run = { date: string; status: string; step: string; startedAt: string; finishedAt: string | null; mailSentAt: string | null }
type Line = { key: string; name: string; n: number; hitRate: number | null; avgReturn: number | null }
type Pred = { ticker: string; pUp: number; pFlat: number; pDown: number; hold: boolean; holdReason: string | null; adxRule: boolean; verdict?: string | null }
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
}

const ANALYST: Record<string, string> = { value: '가치투자자', growth: '성장주 발굴가', macro: '매크로 전략가', risk: '리스크 관리자' }
const STATUS: Record<string, [string, string]> = {
  done: ['완료', '#34D399'], running: ['진행 중', '#FBBF24'], pending: ['대기', '#9CA3AF'],
  holiday: ['휴장', '#9CA3AF'], error: ['오류', '#F87171'],
}
const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '—' : `${(x * 100).toFixed(d)}%`)
const sgn = (x: number) => `${x > 0 ? '+' : ''}${x}`
const scoreColor = (s: number) => {
  if (s > 0) return 'var(--color-up)'
  if (s < 0) return 'var(--color-down)'
  return 'var(--color-text-secondary)'
}
const LABEL: Record<number, string> = { 1: '목표가 먼저', 0: '시간 초과', [-1]: '손절가 먼저' }

function Badge({ status }: Readonly<{ status: string }>) {
  const [label, c] = STATUS[status] ?? [status, '#9CA3AF']
  return <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, color: c, background: `${c}1F` }}>{label}</span>
}

const th: React.CSSProperties = { textAlign: 'left', fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 600, padding: '6px 8px' }
const td: React.CSSProperties = { fontSize: 13, padding: '7px 8px', borderTop: '1px solid var(--color-border-tertiary)' }

function MlDaily() {
  const router = useRouter()
  const params = useSearchParams()
  const [runs, setRuns] = useState<Run[]>([])
  const [card, setCard] = useState<Line[]>([])
  const [resolved, setResolved] = useState(0)
  const [day, setDay] = useState<Day | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const date = params.get('date') ?? runs[0]?.date ?? null

  const loadList = () => fetch('/api/admin/ml/daily').then((r) => r.json()).then((j) => {
    setRuns(j.runs ?? []); setCard(j.scorecard ?? []); setResolved(j.resolved ?? 0)
  })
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

  const sum = new Map((day?.summaries ?? []).map((s) => [s.ticker, s]))
  const pred = new Map((day?.predictions ?? []).map((p) => [p.ticker, p]))
  const outc = new Map((day?.outcomes ?? []).map((o) => [o.ticker, o]))
  const holds = (day?.predictions ?? []).filter((p) => p.hold)

  return (
    <PageShell
      title="타점·토론 기록"
      subtitle="딥러닝 예측(참고 확률)과 가상 분석가 4명의 토론. 관리자 전용 — Tiingo 데이터는 개인 내부 사용만 허용"
      actions={<button onClick={() => router.push('/admin')} style={btn}>관리 홈</button>}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 280px) 1fr', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 16 }}>
          <Card title="실행 날짜" padding={12}>
            {runs.length === 0 && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>아직 실행 기록이 없습니다.</div>}
            {runs.map((r) => (
              <button key={r.date} onClick={() => router.push(`/admin/ml?date=${r.date}`)} style={{
                ...rowBtn, background: r.date === date ? 'var(--color-background-secondary)' : 'transparent',
              }}>
                <span style={{ fontWeight: 600 }}>{r.date}</span>
                <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {r.mailSentAt && <span title="메일 보냄" style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>메일</span>}
                  <Badge status={r.status} />
                </span>
              </button>
            ))}
          </Card>
          <Card title="누적 성적표" action={`확정 ${resolved}건`} padding={14}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>비교 대상</th><th style={th}>건수</th><th style={th}>목표가 먼저</th><th style={th}>평균</th></tr></thead>
              <tbody>{card.map((l) => (
                <tr key={l.key}><td style={td}>{l.name}</td><td style={td}>{l.n}</td><td style={td}>{pct(l.hitRate)}</td><td style={td}>{pct(l.avgReturn, 2)}</td></tr>
              ))}</tbody>
            </table>
            <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 8 }}>
              예측일 종가 진입, 10거래일 안에 +2ATR(목표) / −1ATR(손절) 중 먼저 닿은 쪽. 최소 3개월 쌓인 뒤 비교한다.
            </div>
          </Card>
        </div>

        <div style={{ display: 'grid', gap: 16 }}>
          {!date && <Card><div style={{ fontSize: 14 }}>첫 실행을 기다리는 중입니다 (평일 UTC 22시부터).</div></Card>}
          {date && !day && <Card><div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>불러오는 중...</div></Card>}
          {day?.run && (
            <Card title={`${date} 실행`} action={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Badge status={day.run.status} /> 단계 {day.run.step}
              {day.run.status !== 'done' && day.run.status !== 'holiday' && (
                <button onClick={resume} disabled={busy} style={btn}>{busy ? '실행 중...' : '이어서 실행'}</button>
              )}
            </span>}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 12 }}>
                <Stat label="예측 종목" value={day.predictions.length} />
                <Stat label="판단 보류" value={holds.length} />
                <Stat label="토론 완료" value={`${day.summaries.length}/${day.candidates.length}`} />
                <Stat label="평균 환각률" value={pct(day.summaries.length ? day.summaries.reduce((s, x) => s + x.hallucinationRate, 0) / day.summaries.length : null)} />
              </div>
              <details>
                <summary style={{ fontSize: 12, cursor: 'pointer', color: 'var(--color-text-secondary)' }}>실행 로그</summary>
                <pre style={{ fontSize: 11, whiteSpace: 'pre-wrap', margin: '8px 0 0', color: 'var(--color-text-secondary)' }}>{(day.run.log ?? []).join('\n')}</pre>
              </details>
            </Card>
          )}

          {day && day.candidates.length > 0 && (
            <Card title="토론 후보" action="딥러닝 상위 4 + 무작위 4">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>종목</th><th style={th}>선정</th><th style={th}>상승 확률</th><th style={th}>토론 점수</th>
                  <th style={th}>환각률</th><th style={th}>결과</th><th style={th}>사회자 요약</th></tr></thead>
                <tbody>{day.candidates.map((c) => {
                  const s = sum.get(c.ticker); const p = pred.get(c.ticker); const o = outc.get(c.ticker)
                  const isOpen = open === c.ticker
                  return [
                    <tr key={c.ticker} onClick={() => setOpen(isOpen ? null : c.ticker)} style={{ cursor: 'pointer' }}>
                      <td style={{ ...td, fontWeight: 700 }}>{isOpen ? '▾' : '▸'} {c.ticker}</td>
                      <td style={td}>{c.source === 'dl_top' ? `딥러닝 ${c.rank}위` : '무작위'}</td>
                      <td style={td}>{pct(p?.pUp)}</td>
                      <td style={{ ...td, fontWeight: 700, color: s ? scoreColor(s.score) : undefined }}>{s ? sgn(s.score) : '—'}</td>
                      <td style={td}>{s ? `${pct(s.hallucinationRate)} (${s.numbersUnsupported}/${s.numbersTotal})` : '—'}</td>
                      <td style={td}>{o ? `${LABEL[o.label]} ${pct(o.exitReturn, 2)}` : '대기'}</td>
                      <td style={{ ...td, color: 'var(--color-text-secondary)' }}>{s?.moderator.summary ?? ''}</td>
                    </tr>,
                    isOpen && s && (
                      <tr key={`${c.ticker}-d`}><td colSpan={7} style={{ ...td, background: 'var(--color-background-secondary)' }}>
                        <Detail s={s} ops={day.opinions.filter((x) => x.ticker === c.ticker)} />
                      </td></tr>
                    ),
                  ]
                })}</tbody>
              </table>
            </Card>
          )}

          {day && day.predictions.length > 0 && (
            <Card title="딥러닝 예측 상위 15" action="10거래일 안에 목표가가 먼저 닿을 확률 (참고)">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>종목</th><th style={th}>상승</th><th style={th}>시간 초과</th><th style={th}>하락</th><th style={th}>ADX 규칙</th><th style={th}>진입 판단</th><th style={th}>결과</th></tr></thead>
                <tbody>{day.predictions.filter((p) => !p.hold).slice(0, 15).map((p) => {
                  const o = outc.get(p.ticker)
                  return (
                    <tr key={p.ticker}><td style={{ ...td, fontWeight: 600 }}>{p.ticker}</td><td style={td}>{pct(p.pUp)}</td><td style={td}>{pct(p.pFlat)}</td>
                      <td style={td}>{pct(p.pDown)}</td><td style={td}>{p.adxRule ? '해당' : ''}</td><td style={{ ...td, fontWeight: p.verdict === 'enter' ? 700 : 400 }}>{p.verdict ? VERDICT_LABEL[p.verdict as Verdict] : '—'}</td><td style={td}>{o ? LABEL[o.label] : '대기'}</td></tr>
                  )
                })}</tbody>
              </table>
              {holds.length > 0 && (
                <div style={{ fontSize: 12, marginTop: 10, color: 'var(--color-text-secondary)' }}>
                  판단 보류: {holds.map((h) => `${h.ticker} (${h.holdReason})`).join(' · ')}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </PageShell>
  )
}

function Detail({ s, ops }: Readonly<{ s: Summary; ops: Opinion[] }>) {
  const list = (title: string, xs: string[]) => xs.length > 0 && (
    <div style={{ marginBottom: 8 }}><b style={{ fontSize: 12 }}>{title}</b>
      <ul style={{ margin: '4px 0 0 18px', padding: 0, fontSize: 13 }}>{xs.map((x) => <li key={x}>{x}</li>)}</ul></div>
  )
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
        {Object.keys(ANALYST).map((a) => {
          const r1 = ops.find((o) => o.analyst === a && o.round === 1)
          const r2 = ops.find((o) => o.analyst === a && o.round === 2)
          return (
            <div key={a} style={{ background: 'var(--color-background-primary)', borderRadius: 10, padding: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{ANALYST[a]}</div>
              <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', margin: '2px 0 6px' }}>
                {r1 ? `${r1.stance}(${r1.confidence})` : '—'} → {r2 ? `${r2.stance}(${r2.confidence})` : '—'}
                {r2?.payload.target && ` · ${ANALYST[r2.payload.target] ?? r2.payload.target} 반박`}
              </div>
              {r1?.payload.thesis && <div style={{ fontSize: 13 }}>{r1.payload.thesis}</div>}
              {r2?.payload.rebuttal && <div style={{ fontSize: 12, marginTop: 6, color: 'var(--color-text-secondary)' }}>반박: {r2.payload.rebuttal}</div>}
            </div>
          )
        })}
      </div>
      {list('합의한 점', s.moderator.consensus ?? [])}
      {list('쟁점', s.moderator.disputes ?? [])}
      {list('지켜볼 변수', (s.moderator.watch ?? []).map((w) => w.variable))}
      <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
        모델 {s.model} · 잘못된 인용 {s.invalidCitations}건 · {(s.elapsedMs / 1000).toFixed(1)}초. 가상 분석가이며 실제 인물의 발언이 아니다.
      </div>
    </div>
  )
}

const btn: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, padding: '6px 12px', borderRadius: 16, cursor: 'pointer',
  border: '1px solid var(--color-border-tertiary)', background: 'var(--color-background-primary)', color: 'var(--color-text-primary)',
}
const rowBtn: React.CSSProperties = {
  width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
  padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, color: 'var(--color-text-primary)',
}

export default function Page() {
  return (
    <AdminGuard>
      <Suspense fallback={null}><MlDaily /></Suspense>
    </AdminGuard>
  )
}
