/** 아침 메일 (Resend). 받는 사람은 관리자 한 명뿐이다 (Tiingo 개인 내부 사용). */
import { MODEL_TRACK } from '@/lib/agents/factBrief'
import type { ScoreLine } from './scorecard'
import { FORWARD_TEST, judge } from './forwardTest'

export interface MailCandidate {
  ticker: string; source: string; pUp: number; score: number | null
  summary: string | null; hallucinationRate: number | null
}
export interface MailData {
  date: string
  candidates: MailCandidate[]
  holds: { ticker: string; reason: string }[]
  /** 진입 판단 '지금 진입' 종목과 근거 */
  enters?: { ticker: string; reasons: string[] }[]
  scorecard: ScoreLine[]
  notes: string[]
  adminUrl: string | null
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const ok = (x: number | null): x is number => x !== null && Number.isFinite(x)
const pct = (x: number | null, d = 1) => (ok(x) ? (x * 100).toFixed(d) + '%' : '—')
const plus = (x: number) => (x > 0 ? '+' : '')
const signedPct = (x: number | null) => (ok(x) ? plus(x) + (x * 100).toFixed(2) + '%' : '—')
const scoreText = (s: number | null) => (s === null ? '토론 실패' : plus(s) + String(s))
const sourceText = (s: string) => (s === 'dl_top' ? '딥러닝 상위' : s === 'discover' ? '기술적 분석 추천' : '무작위')

export function mailSubject(d: MailData): string {
  const done = d.candidates.filter((c) => c.score !== null).length
  return `[종합 분석 브리핑] ${d.date} 미국장 — 토론 ${done}종목`
}

export function mailHtml(d: MailData): string {
  const td = 'padding:6px 8px;border-bottom:1px solid #eee;font-size:13px'
  const th = `${td};text-align:left;color:#666;font-weight:600`
  const rows = d.candidates.map((c) => `<tr>
    <td style="${td}"><b>${esc(c.ticker)}</b></td>
    <td style="${td}">${sourceText(c.source)}</td>
    <td style="${td}">${pct(c.pUp)}</td>
    <td style="${td}">${scoreText(c.score)}</td>
    <td style="${td}">${pct(c.hallucinationRate)}</td>
    <td style="${td}">${esc(c.summary ?? '')}</td></tr>`).join('')
  const spy = d.scorecard.find((s) => s.key === 'spy')
  const pp = (x: number | null) => (ok(x) ? plus(x) + (x * 100).toFixed(1) + '%p' : '—')
  const sc = d.scorecard.map((s) => `<tr><td style="${td}">${esc(s.name)}</td><td style="${td}">${s.n} (${s.days}일)</td>
    <td style="${td}">${pct(s.hitRate)}</td><td style="${td}">${s.key === 'all' ? '—' : pp(s.excessHit)}</td>
    <td style="${td}">${signedPct(s.netReturn)}</td><td style="${td}">${judge(s, spy) ?? ''}</td></tr>`).join('')
  const holdList = d.holds.map((h) => esc(h.ticker) + ' — ' + esc(h.reason)).join('; ')
  const holds = d.holds.length ? `<p style="font-size:13px"><b>판단 보류</b> (모델 입력이 학습 범위 밖): ${holdList}</p>` : ''
  const enterList = (d.enters ?? []).map((e) => `<li><b>${esc(e.ticker)}</b> — ${e.reasons.map(esc).join(' · ')}</li>`).join('')
  const enters = `<h3 style="font-size:15px;margin-top:20px">지금 진입 판단 (${(d.enters ?? []).length}종목)</h3>` +
    (enterList ? `<ul style="font-size:13px;padding-left:18px">${enterList}</ul>` : '<p style="font-size:13px;color:#666">오늘은 조건을 모두 갖춘 종목이 없습니다.</p>') +
    '<p style="font-size:12px;color:#666">상승 확률 상위 20% + (토론 찬성 또는 ADX 상승 추세) + 토론 반대 없음. 종가 기준 판단이며, 장중에는 1차 진입가 근처인지 종목 화면에서 확인하세요.</p>'
  const notes = d.notes.length ? `<p style="font-size:12px;color:#a60">${d.notes.map(esc).join('<br>')}</p>` : ''
  const link = d.adminUrl ? `<p><a href="${esc(d.adminUrl)}">관리자 화면에서 토론 전문 보기</a></p>` : ''
  return `<div style="font-family:-apple-system,'Malgun Gothic',sans-serif;max-width:760px">
  <h2 style="font-size:18px">${esc(d.date)} 미국장 마감 기준 브리핑</h2>
  <p style="font-size:12px;color:#666">상승 확률 = 딥러닝(${MODEL_TRACK.version})이 본 '10거래일 안에 +2ATR 목표가에 손절가보다 먼저 닿을' 확률. 참고용 —
  과거 시험 구간 정밀도 ${MODEL_TRACK.buyPrecision}% (매일 사는 기준 ${MODEL_TRACK.dailyBuyBaseline}%).
  토론 점수는 가상 분석가 4명의 2라운드 입장 합(−20~+20)이며 실제 인물의 의견이 아니다. 투자 권유가 아니다.</p>
  <table style="border-collapse:collapse;width:100%"><tr><th style="${th}">종목</th><th style="${th}">선정</th><th style="${th}">상승 확률</th>
  <th style="${th}">토론 점수</th><th style="${th}">환각률</th><th style="${th}">사회자 요약</th></tr>${rows}</table>
  ${enters}
  ${holds}
  <h3 style="font-size:15px;margin-top:20px">포워드 테스트 성적표 (${FORWARD_TEST.start} 시작, ${FORWARD_TEST.decideOn} 판정)</h3>
  <table style="border-collapse:collapse"><tr><th style="${th}">비교 대상</th><th style="${th}">건수 (일수)</th><th style="${th}">목표가 먼저</th><th style="${th}">같은 날 전체 대비</th><th style="${th}">평균 (비용 후)</th><th style="${th}">판정</th></tr>${sc}</table>
  ${notes}${link}</div>`
}

export async function sendMail(d: MailData): Promise<{ sent: boolean; reason?: string }> {
  const key = process.env.RESEND_API_KEY
  const to = process.env.ADMIN_EMAIL
  if (!key || !to) return { sent: false, reason: 'RESEND_API_KEY 또는 ADMIN_EMAIL 없음' }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM ?? 'Stock AI <onboarding@resend.dev>',
      to: [to], subject: mailSubject(d), html: mailHtml(d),
    }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!r.ok) return { sent: false, reason: `Resend ${r.status}: ${(await r.text()).slice(0, 200)}` }
  return { sent: true }
}
