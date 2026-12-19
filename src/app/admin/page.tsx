'use client'
/**
 * AdminPage — 요약 카드 + 왼쪽 메뉴 + 오른쪽 내용 카드
 *   접근 요청 : 대기 중 요청 승인·거부, 처리 완료 목록
 *   사용자    : 가입 사용자 목록과 삭제
 */
import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { PageShell, Card, Stat, SegTabs } from '@/components/ui'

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

type Section = 'requests' | 'users'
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
  const [section,  setSection]  = useState<Section>('requests')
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

  const MENU: { key: Section; label: string; count: number }[] = [
    { key: 'requests', label: '접근 요청', count: pending.length },
    { key: 'users',    label: '사용자',    count: users.length },
  ]

  const actionBtn = (kind: 'approve' | 'reject' | 'delete'): React.CSSProperties => ({
    padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
    border: 'none',
    background: kind === 'approve' ? 'var(--color-accent-primary)' : 'rgba(248,113,113,0.14)',
    color: kind === 'approve' ? '#fff' : '#F87171',
  })

  return (
    <PageShell
      title="관리" subtitle={session?.user?.email ?? undefined} maxWidth={1100}
      actions={<button onClick={() => router.push('/admin/ml')} style={{
        fontSize: 12, fontWeight: 600, padding: '6px 12px', borderRadius: 16, cursor: 'pointer',
        border: '1px solid var(--color-border-tertiary)', background: 'var(--color-background-primary)', color: 'var(--color-text-primary)',
      }}>타점·토론 기록</button>}
    >
      {/* ── 요약 ── */}
      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16 }}>
          <Stat label="대기 중 요청" value={`${pending.length}건`} color={pending.length ? STATUS_COLOR.pending : undefined} sub="승인 또는 거부 필요" />
          <Stat label="승인" value={`${approved}건`} color={STATUS_COLOR.approved} />
          <Stat label="거부" value={`${rejected}건`} color={STATUS_COLOR.rejected} />
          <Stat label="가입 사용자" value={`${users.length}명`} />
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        {/* ── 왼쪽 메뉴 ── */}
        <Card padding={8}>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {MENU.map(m => {
              const on = m.key === section
              return (
                <button
                  key={m.key}
                  onClick={() => setSection(m.key)}
                  aria-current={on ? 'page' : undefined}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                    padding: '11px 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
                    background: on ? 'rgba(59,130,246,0.16)' : 'transparent',
                    color: on ? 'var(--color-accent-light)' : 'var(--color-text-primary)',
                    fontSize: 14, fontWeight: on ? 700 : 500, textAlign: 'left',
                  }}
                >
                  {m.label}
                  <span style={{
                    fontSize: 12, fontWeight: 700, minWidth: 22, padding: '1px 7px', borderRadius: 10, textAlign: 'center',
                    background: m.key === 'requests' && m.count ? 'var(--color-up)' : 'var(--color-background-secondary)',
                    color: m.key === 'requests' && m.count ? '#fff' : 'var(--color-text-secondary)',
                  }}>{m.count}</span>
                </button>
              )
            })}
          </nav>
        </Card>

        {/* ── 오른쪽 내용 ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          {section === 'requests' && (
            <>
              <Card title={`대기 중 (${pending.length})`}>
                {pending.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 13 }}>대기 중인 요청이 없습니다.</p>
                ) : pending.map(req => (
                  <div key={req.id} style={rowStyle}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <Avatar text={req.email} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{req.email}</div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>요청 {fmtDateTime(req.requestedAt)}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={() => handleAction(req.id, 'approved')} style={actionBtn('approve')}>승인</button>
                      <button onClick={() => handleAction(req.id, 'rejected')} style={actionBtn('reject')}>거부</button>
                    </div>
                  </div>
                ))}
              </Card>

              {reviewed.length > 0 && (
                <Card
                  title={`처리 완료 (${reviewed.length})`}
                  action={
                    <SegTabs
                      size="sm"
                      value={reviewFilter}
                      onChange={setReviewFilter}
                      options={[
                        { key: 'all', label: '전체' },
                        { key: 'approved', label: `승인 ${approved}` },
                        { key: 'rejected', label: `거부 ${rejected}` },
                      ]}
                    />
                  }
                >
                  {shownReviewed.map(req => (
                    <div key={req.id} style={rowStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <Avatar text={req.email} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{req.email}</div>
                          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                            요청 {fmtDateTime(req.requestedAt)}
                            {req.reviewedAt && ` · 처리 ${fmtDateTime(req.reviewedAt)}`}
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={req.status} />
                    </div>
                  ))}
                </Card>
              )}
            </>
          )}

          {section === 'users' && (
            <Card title={`사용자 (${users.length})`} action="삭제하면 포지션·관심종목도 함께 지워집니다">
              {users.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 13 }}>등록된 사용자가 없습니다.</p>
              ) : users.map(u => {
                const isSelf = u.email === session?.user?.email
                return (
                  <div key={u.id} style={rowStyle}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <Avatar text={u.name ?? u.email ?? '?'} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.email ?? '(이메일 없음)'}</span>
                          {isSelf && (
                            <span style={{
                              fontSize: 11, padding: '2px 8px', borderRadius: 10, fontWeight: 600,
                              background: 'rgba(59,130,246,0.16)', color: 'var(--color-accent-light)',
                            }}>관리자</span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {u.name ?? '이름 없음'} · 가입 {fmtDate(u.createdAt)}
                        </div>
                      </div>
                    </div>
                    {!isSelf && (
                      <button onClick={() => handleDeleteUser(u.id)} style={actionBtn('delete')}>삭제</button>
                    )}
                  </div>
                )
              })}
            </Card>
          )}
        </div>
      </div>
    </PageShell>
  )
}
