'use client'
/**
 * AdminPage — 요약 카드 + 왼쪽 메뉴 + 오른쪽 내용 카드
 *   접근 요청 : 대기 중 요청 승인·거부, 처리 완료 목록
 *   사용자    : 가입 사용자 목록과 삭제
 */
import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { PageShell, SegTabs } from '@/components/ui'
import CalendarAlerts from '@/components/CalendarAlerts'
import type { CalAlert } from '@/lib/calendar/alerts'

type AccessRequest = {
  id:          string
  email:       string
  status:      'pending' | 'approved' | 'rejected'
  requestedAt: string
  reviewedAt:  string | null
}

type UserRow = {
  id:        string
  email:     string | null
  name:      string | null
  createdAt: string
}

type ReviewFilter = 'all' | 'approved' | 'rejected'

const STATUS_LABEL: Record<string, string> = {
  pending:  '대기',
  approved: '승인',
  rejected: '거부',
}

const STATUS_COLOR: Record<string, string> = {
  pending:  '#FBBF24',
  approved: '#34D399',
  rejected: '#F87171',
}

const fmtDateTime = (s: string) => new Date(s).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })
const fmtDate     = (s: string) => new Date(s).toLocaleDateString('ko-KR')

function StatusBadge({ status }: { status: string }) {
  const c = STATUS_COLOR[status] ?? 'var(--color-text-secondary)'
  return (
    <span style={{
      fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 20,
      color: c, background: `${c}1F`, whiteSpace: 'nowrap',
    }}>
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

function Avatar({ text }: { text: string }) {
  return (
    <div style={{
      width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
      display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 700,
      background: 'var(--color-background-secondary)', color: 'var(--color-accent-light)',
    }}>
      {(text[0] ?? '?').toUpperCase()}
    </div>
  )
}

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  padding: '12px 0', borderBottom: '1px solid var(--color-border-tertiary)',
}

export default function AdminPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [requests, setRequests] = useState<AccessRequest[]>([])
  const [users,    setUsers]    = useState<UserRow[]>([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const [alerts,   setAlerts]   = useState<CalAlert[]>([])
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all')

  useEffect(() => {
    if (status === 'unauthenticated') { router.push('/login'); return }
    if (status !== 'authenticated') return

    const doFetch = async () => {
      try {
        const [reqRes, usersRes] = await Promise.all([
          fetch('/api/admin/requests'),
          fetch('/api/admin/users'),
        ])
        const [reqData, usersData] = await Promise.all([reqRes.json(), usersRes.json()])
        if (reqData.error) { setError(reqData.error); return }
        setRequests(reqData)
        setUsers(usersData)
      } catch {
        setError('데이터 로드 실패')
      } finally {
        setLoading(false)
      }
    }
    doFetch()
    // 일정 알림은 못 받아도 관리 화면은 그대로 쓴다
    fetch('/api/admin/calendar?alerts=1').then(r => r.json()).then(d => setAlerts(d.alerts ?? [])).catch(() => {})
  }, [status, router])

  const handleDeleteUser = async (userId: string) => {
    if (!confirm('이 사용자를 삭제하시겠습니까? 포지션, 관심종목 등 모든 데이터가 영구 삭제됩니다.')) return
    try {
      const r    = await fetch('/api/admin/users', {
        method:  'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ userId }),
      })
      const data = await r.json()
      if (data.error) { alert(data.error); return }
      setUsers(prev => prev.filter(u => u.id !== userId))
    } catch {}
  }

  const handleAction = async (id: string, action: 'approved' | 'rejected') => {
    try {
      const r    = await fetch('/api/admin/requests', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ id, status: action }),
      })
      const data = await r.json()
      if (data.error) return
      setRequests(prev => prev.map(req => req.id === id ? { ...req, ...data } : req))
    } catch {}
  }

  if (status === 'loading' || loading) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--color-background-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--color-text-secondary)', fontSize: 14 }}>로딩 중...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--color-background-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--color-error-text)', fontSize: 14 }}>{error}</span>
      </div>
    )
  }

  const pending  = requests.filter(r => r.status === 'pending')
  const reviewed = requests.filter(r => r.status !== 'pending')
  const approved = reviewed.filter(r => r.status === 'approved').length
  const rejected = reviewed.length - approved
  const shownReviewed = reviewFilter === 'all' ? reviewed : reviewed.filter(r => r.status === reviewFilter)

  const actionBtn = (kind: 'approve' | 'reject' | 'delete'): React.CSSProperties => ({
    padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
    border: 'none',
    background: kind === 'approve' ? 'var(--color-accent-primary)' : 'transparent',
    color: kind === 'approve' ? '#fff' : 'var(--color-up)',
    ...(kind === 'approve' ? {} : { border: '1px solid #4A2730' }),
  })

  const sheet: React.CSSProperties = {
    background: 'var(--color-background-primary)', border: '1px solid var(--color-border-secondary)',
    borderRadius: 'var(--radius-card)', padding: '2px 18px',
  }
  const head = (title: string, aside?: React.ReactNode) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, margin: '36px 0 12px' }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
      {aside && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{aside}</div>}
    </div>
  )

  return (
    <PageShell
      kicker="사용자 관리"
      title={pending.length ? `승인을 기다리는 요청이 ${pending.length}건 있습니다.` : '승인을 기다리는 요청이 없습니다.'}
      maxWidth={760}
      actions={<button onClick={() => router.push('/admin/ml')} style={{
        fontSize: 13, fontWeight: 500, padding: '8px 14px', borderRadius: 8, cursor: 'pointer',
        border: '1px solid var(--color-border-secondary)', background: 'var(--color-background-secondary)', color: 'var(--color-text-primary)',
      }}>종합 분석·토론 기록</button>}
    >
      <CalendarAlerts alerts={alerts} />
      {pending.length > 0 && (
        <section style={sheet}>
          {pending.map((req, i) => (
            <div key={req.id} style={{ ...rowStyle, ...(i === pending.length - 1 ? { borderBottom: 0 } : {}) }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <Avatar text={req.email} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{req.email}</div>
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{fmtDateTime(req.requestedAt)}에 요청</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => handleAction(req.id, 'approved')} style={actionBtn('approve')}>승인</button>
                <button onClick={() => handleAction(req.id, 'rejected')} style={actionBtn('reject')}>거부</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {head('가입한 사용자', `${users.length}명, 삭제하면 포지션·관심종목도 함께 지워집니다`)}
      <section style={sheet}>
        {users.length === 0 ? (
          <p style={{ margin: '14px 0', color: 'var(--color-text-secondary)', fontSize: 13 }}>가입한 사용자가 없습니다.</p>
        ) : users.map((u, i) => {
          const isSelf = u.email === session?.user?.email
          return (
            <div key={u.id} style={{ ...rowStyle, ...(i === users.length - 1 ? { borderBottom: 0 } : {}) }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <Avatar text={u.name ?? u.email ?? '?'} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name ?? u.email ?? '(이름 없음)'}</span>
                    {isSelf && <span style={{ fontSize: 11, padding: '1px 7px', borderRadius: 9, background: 'var(--color-select)', color: 'var(--color-accent-light)' }}>나, 관리자</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {u.email ?? '이메일 없음'}, {fmtDate(u.createdAt)} 가입
                  </div>
                </div>
              </div>
              {!isSelf && <button onClick={() => handleDeleteUser(u.id)} style={actionBtn('delete')}>삭제</button>}
            </div>
          )
        })}
      </section>

      {reviewed.length > 0 && (
        <>
          {head('처리한 요청', (
            <SegTabs size="sm" value={reviewFilter} onChange={setReviewFilter} options={[
              { key: 'all', label: `전체 ${reviewed.length}` },
              { key: 'approved', label: `승인 ${approved}` },
              { key: 'rejected', label: `거부 ${rejected}` },
            ]} />
          ))}
          <section style={sheet}>
            {shownReviewed.map((req, i) => (
              <div key={req.id} style={{ ...rowStyle, ...(i === shownReviewed.length - 1 ? { borderBottom: 0 } : {}) }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <Avatar text={req.email} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{req.email}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {fmtDateTime(req.requestedAt)}에 요청{req.reviewedAt && `, ${fmtDateTime(req.reviewedAt)}에 처리`}
                    </div>
                  </div>
                </div>
                <StatusBadge status={req.status} />
              </div>
            ))}
          </section>
        </>
      )}
    </PageShell>
  )
}
