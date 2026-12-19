/**
 * NextAuth 설정
 *
 * - Credentials (email/password) + Google OAuth 지원
 * - 세션: JWT 기반
 * - signIn 콜백에서 관리자 여부·차단 여부·DB 승인 여부를 순서대로 확인
 * - jwt/session 콜백에서 id·isAdmin을 토큰/세션에 주입
 */
import type { NextAuthOptions } from 'next-auth'
import { PrismaAdapter } from '@auth/prisma-adapter'
import GoogleProvider from 'next-auth/providers/google'
import CredentialsProvider from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { prisma } from './prisma'
import { isAdminEmail } from './authz'

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  providers: [
    GoogleProvider({
      clientId:     process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    CredentialsProvider({
      name: '이메일',
      credentials: {
        email:    { label: '이메일', type: 'email' },
        password: { label: '비밀번호', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null

        // DB에서 유저 조회 후 bcrypt로 비밀번호 검증
        const user = await prisma.user.findUnique({
          where: { email: credentials.email as string },
        })
        if (!user?.password) return null

        const ok = await bcrypt.compare(credentials.password as string, user.password)
        if (!ok) return null

        return { id: user.id, email: user.email, name: user.name, image: user.image }
      },
    }),
  ],
  session: { strategy: 'jwt' },
  pages: {
    signIn: '/login',
    error:  '/login',
  },
  cookies: {
    csrfToken: {
      name: 'next-auth.csrf-token',
      options: {
        httpOnly: true,
        sameSite: 'lax' as const,
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
    sessionToken: {
      name: process.env.NODE_ENV === 'production'
        ? '__Secure-next-auth.session-token'
        : 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax' as const,
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!user.email) return false

      // Google 은 이메일 검증이 된 계정만 받는다
      if (account?.provider === 'google' && (profile as { email_verified?: boolean } | undefined)?.email_verified === false) {
        return false
      }

      // 관리자는 환경변수로 직접 허용 — 단, 이메일 소유가 검증되는 Google 로그인일 때만.
      // (비밀번호 계정은 이메일 소유 확인 없이 만들어졌을 수 있으므로 관리자 이메일로는 쓸 수 없다)
      if (isAdminEmail(user.email)) return account?.provider === 'google'

      // 관리자에 의해 차단된 이메일 확인
      const ban = await prisma.bannedEmail.findFirst({
        where: { email: user.email, bannedUntil: { gt: new Date() } },
      })
      if (ban) return false

      // DB에서 승인된 요청 확인
      const request = await prisma.accessRequest.findFirst({
        where: { email: user.email, status: 'approved' },
      })
      return !!request
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id
        token.isAdmin = isAdminEmail(user.email) && account?.provider === 'google'
      }
      return token
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id      = token.id
        ;(session.user as any).isAdmin = token.isAdmin
      }
      return session
    },
  },
}
