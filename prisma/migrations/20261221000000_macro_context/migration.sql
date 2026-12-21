-- 토론 자료 전용 금리·물가·고용 요약 (모델 입력 아님). GitHub Actions 의 ml-sync 가 매일 채운다.
CREATE TABLE "ml_macro_context" (
    "date" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ml_macro_context_pkey" PRIMARY KEY ("date")
);

ALTER TABLE "ml_macro_context" ENABLE ROW LEVEL SECURITY;
