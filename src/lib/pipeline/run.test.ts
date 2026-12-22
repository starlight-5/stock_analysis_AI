import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ run: {} as Record<string, unknown>, summaries: [] as string[], verdicts: 0 }))
const mail = vi.hoisted(() => ({ notes: [] as string[] }))

vi.mock('@/lib/prisma', () => {
  const cands = [['AMAT', 'dl_top'], ['TSLA', 'random'], ['BA', 'discover'], ['CRM', 'discover']]
    .map(([ticker, source], i) => ({ date: '2026-12-21', ticker, source, rank: i + 1 }))
  const none = { findMany: async () => [] }
  return {
    prisma: {
      mlDailyRun: {
        upsert: async () => db.run,
        findUnique: async () => db.run,
        findMany: async () => [],
        update: async ({ data }: { data: object }) => Object.assign(db.run, data),
      },
      mlCandidate: { findMany: async () => [...cands] },
      mlDebateSummary: { findMany: async () => db.summaries.map((ticker) => ({ date: '2026-12-21', ticker, score: 1 })) },
      mlPrediction: none, mlOutcome: none, mlPrice: none,
      $queryRaw: async () => [],
      $executeRaw: async () => { db.verdicts++; return 0 },
    },
  }
})
vi.mock('./predict', () => ({ pickCandidates: vi.fn(), pickDiscover: vi.fn(), predictAll: vi.fn() }))
vi.mock('./mail', () => ({ sendMail: async (d: { notes: string[] }) => { mail.notes = d.notes; return { sent: true } } }))

import { runDaily } from './run'

// 남은 시간이 토론 하나를 시작하기에 모자란 호출
const call = (now: string) => runDaily({ date: '2026-12-21', now: new Date(now), budgetMs: 10_000 })

describe('토론이 남은 채 시간이 다 된 실행', () => {
  beforeEach(() => {
    db.run = { step: 'debate', status: 'running', progress: {}, log: [] }
    db.verdicts = 0; mail.notes = []
  })
  it('딥러닝 상위·무작위 토론이 남았으면 판단하지 않고 다음 호출을 기다린다', async () => {
    db.summaries = ['AMAT']
    expect((await call('2026-12-22T03:10:00Z')).status).toBe('running')
    expect(db.verdicts).toBe(0)
  })
  it('발굴 토론만 남았으면 중간 판정을 낸다', async () => {
    db.summaries = ['AMAT', 'TSLA', 'BA']
    expect((await call('2026-12-22T03:10:00Z')).status).toBe('running')
    expect(db.verdicts).toBe(1)
  })
  it('마지막 실행이면 토론이 남아도 판단·메일까지 끝내고 남은 종목을 적는다', async () => {
    db.summaries = ['AMAT', 'TSLA', 'BA']
    const r = await call('2026-12-22T05:10:00Z')
    expect(r.status).toBe('done')
    expect(db.run.status).toBe('done')
    expect(mail.notes.join()).toContain('CRM')
    expect(db.run.log).toHaveLength(r.log.length) // 로그가 겹쳐 쌓이지 않는다
  })
})
