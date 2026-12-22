'use client'
/** 실적·지표 캘린더 (관리자 전용) */
import { useEffect, useState } from 'react'
import AdminGuard from '@/components/AdminGuard'
import { Btn, PageShell } from '@/components/ui'
import CalendarView, { type CalendarData } from './CalendarView'

function Loader() {
  const [data, setData] = useState<CalendarData | null>(null)
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    fetch('/api/admin/calendar')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setFailed(true))
  }
  useEffect(load, [])
  if (data) return <CalendarView data={data} />
  return failed
    ? <PageShell title="일정을 불러오지 못했습니다." actions={<Btn onClick={load}>다시 불러오기</Btn>}>{null}</PageShell>
    : <PageShell title="일정을 불러오는 중입니다.">{null}</PageShell>
}

export default function CalendarPage() {
  return <AdminGuard><Loader /></AdminGuard>
}
