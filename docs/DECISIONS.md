# 결정 기록 — 투자 대가 토론 × 딥러닝 타점 분류

기존 웹사이트와 새 기능이 겹치는 부분을 어떻게 처리할지 정한 기록 (2026-12-19).

| 영역 | 결정 | 이유 |
|---|---|---|
| 로그인 | **NextAuth + Prisma 유지** (기획의 Supabase Auth 대신). 새 테이블도 Prisma 모델로 추가 | 이미 Google 로그인·접근 승인이 돌아가고 있고, 이메일 가입을 막아 보안 문제를 해결했다. DB 는 그대로 Supabase Postgres |
| 새 기능 접근 권한 | **새 기능 화면·API 는 관리자만**. 화면은 `AdminGuard`, API 는 `requireAdmin()` (`src/lib/authz.ts`) | Tiingo 무료 플랜은 개인 내부 사용만 허용 → 접근 승인을 받은 다른 사용자에게도 보여 주면 안 된다 |
| LLM 호출 | **모든 호출은 `src/lib/llm.ts`** 를 거친다. 모델은 역할(default/analyst/moderator)로 고르고 이름은 환경 변수(`LLM_MODEL_*`)로 바꾼다 | 기획의 "모델 교체 가능" 원칙, Gemini/Claude 비교 실험 |
| 기술 지표 | **`src/lib/indicators.ts` 는 화면용으로 그대로 둔다.** 서빙용 피처는 `ml/SPEC.md` 를 옮긴 별도 모듈 | 공식을 바꾸면 기존 화면 숫자가 바뀐다 |
| 기존 추천 생성 (`/api/recommendations/generate` + GitHub Actions) | **그대로 둔다.** 새 일일 파이프라인은 별도 경로·테이블·Cron 으로 나란히 추가 | 둘은 데이터(Yahoo vs Tiingo), 대상(한·미 섹터 종목 vs S&P 100), 저장 테이블이 달라 서로 덮어쓰지 않는다 |
