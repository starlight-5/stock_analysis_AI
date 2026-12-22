/** 실적·지표 일정을 손봐야 할 때 뜨는 알림 띠. 할 일이 없으면 아무것도 그리지 않는다. */
import type { CalAlert } from '@/lib/calendar/alerts'

export default function CalendarAlerts({ alerts }: { alerts: CalAlert[] }) {
  if (!alerts.length) return null
  return (
    <section role="status" style={{
      marginBottom: 20, padding: '4px 18px', borderRadius: 'var(--radius-card)',
      background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning-border)',
    }}>
      {alerts.map((a, i) => (
        <div key={a.id} style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap',
          padding: '12px 0', borderTop: i ? '1px solid var(--color-warning-border)' : 0,
        }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-warning-text)' }}>{a.title}</div>
            <div style={{ marginTop: 2, fontSize: 13, color: 'var(--color-text-sub)' }}>{a.action}</div>
          </div>
          {a.url && <a href={a.url} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: 'var(--color-accent-muted)', whiteSpace: 'nowrap' }}>
            {a.url.includes('github.com') ? '실행 상태 보기' : '공식 일정 보기'}
          </a>}
        </div>
      ))}
    </section>
  )
}
