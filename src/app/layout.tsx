/**
 * RootLayout
 * Next.js App Router의 최상위 레이아웃 컴포넌트.
 * - globals.css를 통해 테마 변수 및 글로벌 스타일 적용
 * - SessionProvider로 NextAuth 세션 컨텍스트 주입
 * - AppNav(넓은 화면: 위쪽 탭 / 좁은 화면: 아래 탭)를 공통 레이아웃으로 설정
 * - 글꼴: IBM Plex Sans KR (next/font 로 자체 호스팅)
 */
import './globals.css'
import SessionProvider from '@/components/SessionProvider'
import AppNav from '@/components/AppNav'
import { IBM_Plex_Sans_KR } from 'next/font/google'

const plex = IBM_Plex_Sans_KR({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-plex',
})

export const metadata = {
  title: 'AI 주식 분석 대시보드',
  description: '한국·미국 주식을 AI가 분석해 매수·매도 전략을 자동으로 수립하는 개인 투자 도구',
  openGraph: {
    title: 'AI 주식 분석 대시보드',
    description: '한국·미국 주식을 AI가 분석해 매수·매도 전략을 자동으로 수립하는 개인 투자 도구',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AI 주식 분석 대시보드',
    description: '한국·미국 주식을 AI가 분석해 매수·매도 전략을 자동으로 수립하는 개인 투자 도구',
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={plex.variable}>
      <body>
        <SessionProvider>
          <AppNav />
          {children}
        </SessionProvider>
      </body>
    </html>
  )
}
