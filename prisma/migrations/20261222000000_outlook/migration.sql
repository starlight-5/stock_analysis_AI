-- 토론 자료 전용 회사 실적 전망 (모델 입력 아님). GitHub Actions 의 ml-sync 가 매일 채운다.
CREATE TABLE "ml_outlook" (
    "ticker" TEXT NOT NULL,
    "filed" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ml_outlook_pkey" PRIMARY KEY ("ticker", "filed")
);

ALTER TABLE "ml_outlook" ENABLE ROW LEVEL SECURITY;
