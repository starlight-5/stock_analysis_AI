# 결정 기록 — 투자 대가 토론 × 딥러닝 타점 분류

기존 웹사이트와 새 기능이 겹치는 부분을 어떻게 처리할지 정한 기록 (2026-12-19).

| 영역 | 결정 | 이유 |
|---|---|---|
| 로그인 | **NextAuth + Prisma 유지** (기획의 Supabase Auth 대신). 새 테이블도 Prisma 모델로 추가 | 이미 Google 로그인·접근 승인이 돌아가고 있고, 이메일 가입을 막아 보안 문제를 해결했다. DB 는 그대로 Supabase Postgres |
| 새 기능 접근 권한 | **새 기능 화면·API 는 관리자만**. 화면은 `AdminGuard`, API 는 `requireAdmin()` (`src/lib/authz.ts`) | Tiingo 무료 플랜은 개인 내부 사용만 허용 → 접근 승인을 받은 다른 사용자에게도 보여 주면 안 된다 |
| LLM 호출 | **모든 호출은 `src/lib/llm.ts`** 를 거친다. 모델은 역할(default/analyst/moderator)로 고르고 이름은 환경 변수(`LLM_MODEL_*`)로 바꾼다 | 기획의 "모델 교체 가능" 원칙, Gemini/Claude 비교 실험 |
| 기술 지표 | **`src/lib/indicators.ts` 는 화면용으로 그대로 둔다.** 서빙용 피처는 `ml/SPEC.md` 를 옮긴 별도 모듈 | 공식을 바꾸면 기존 화면 숫자가 바뀐다 |
| 기존 추천 생성 (`/api/recommendations/generate` + GitHub Actions) | **유지.** 새 일일 파이프라인은 별도 경로·테이블·Cron 으로 나란히 추가 | 새 기능은 Tiingo 라이선스로 관리자만 볼 수 있고 미국 S&P 100만 다뤄, 승인된 다른 사용자용 추천과 한국 종목 추천을 대신할 수 없다. 두 기능은 데이터·테이블이 달라 서로 덮어쓰지 않는다 |
| Discord 알림 | **제거** (포지션 등록·변경 알림, 포지션 일일 리포트, 접근 요청 알림) | 사용자 결정. 접근 요청은 /admin 화면에서 확인한다 |
