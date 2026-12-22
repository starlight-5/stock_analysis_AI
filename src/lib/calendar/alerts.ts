/**
 * 관리 화면 알림: 일정 데이터를 손봐야 할 때만 나온다.
 *   1) 코드에 넣은 공식 일정이 한 달 안에 끝난다
 *   2) CPI·고용의 실제 발표일이 넣어 둔 일정과 다르다
 *   3) 매일 도는 자동 갱신(ml-sync)이 멈췄다
 */
import { FOMC, type MacroContext } from '@/lib/agents/macroEvents'
import { CPI, JOBS, PCE, PPI } from './schedule'
import { addDays } from './events'

export interface CalAlert { id: string; title: string; action: string; url?: string }

export interface AlertInput {
  today: string
  /** ml_macro_context 마지막 갱신 */
  syncedAt: Date | null
  /** 가장 최근 실적 공시 */
  lastFiling: Date | null
  releases?: MacroContext['releases']
  now: Date
}

const BLS = 'https://www.bls.gov/schedule/news_release/'
const SOURCES = [
  { id: 'fomc', name: 'FOMC', dates: FOMC.map(([d]) => d), url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
  { id: 'cpi', name: 'CPI', dates: CPI, url: `${BLS}cpi.htm` },
  { id: 'jobs', name: '고용지표', dates: JOBS, url: `${BLS}empsit.htm` },
  { id: 'ppi', name: 'PPI', dates: PPI, url: `${BLS}ppi.htm` },
  { id: 'pce', name: 'PCE·GDP', dates: PCE, url: 'https://www.bea.gov/news/schedule' },
]
const ENDING_DAYS = 30
/** 주말에는 돌지 않으므로 금요일 → 월요일(3일)에 여유를 둔다 */
const SYNC_STALE_DAYS = 5
/** 100개 회사 공시가 가장 오래 비었던 기간이 15일 */
const FILING_STALE_DAYS = 30

export function calendarAlerts(x: AlertInput): CalAlert[] {
  const out: CalAlert[] = []
  for (const s of SOURCES) {
    const last = s.dates[s.dates.length - 1]
    if (last <= addDays(x.today, ENDING_DAYS)) out.push({
      id: `${s.id}-ending`, url: s.url,
      title: `${s.name} 일정이 ${last}까지만 들어 있습니다`,
      action: '공식 일정에 다음 해 날짜가 올라왔는지 보고 추가해 주세요.',
    })
  }
  for (const [id, actual] of [['cpi', x.releases?.cpi], ['jobs', x.releases?.jobs]] as const) {
    const s = SOURCES.find((v) => v.id === id)!
    const latest = actual?.[0]
    const inRange = latest && latest >= s.dates[0] && latest <= s.dates[s.dates.length - 1]
    if (inRange && !s.dates.includes(latest)) out.push({
      id: `${id}-moved`, url: s.url,
      title: `${s.name}가 일정과 다른 날(${latest})에 발표됐습니다`,
      action: '발표 일정이 바뀐 것 같습니다. 공식 일정과 맞춰 주세요.',
    })
  }
  const age = (d: Date | null) => (d ? (x.now.getTime() - d.getTime()) / 86_400_000 : Infinity)
  const actions = 'https://github.com/starlight-5/stock_analysis_AI/actions/workflows/ml-sync.yml'
  if (age(x.syncedAt) > SYNC_STALE_DAYS) out.push({
    id: 'sync-stale', url: actions,
    title: x.syncedAt ? `지표 자동 갱신이 ${Math.floor(age(x.syncedAt))}일째 멈췄습니다` : '지표 자동 갱신 기록이 없습니다',
    action: 'GitHub Actions에서 ml-sync 실행 상태를 확인해 주세요.',
  })
  if (age(x.lastFiling) > FILING_STALE_DAYS) out.push({
    id: 'filing-stale', url: actions,
    title: x.lastFiling ? `새 실적 공시가 ${Math.floor(age(x.lastFiling))}일째 들어오지 않습니다` : '실적 공시 기록이 없습니다',
    action: 'GitHub Actions에서 ml-sync 실행 상태를 확인해 주세요.',
  })
  return out
}
