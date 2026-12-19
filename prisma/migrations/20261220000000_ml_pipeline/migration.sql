-- CreateTable
CREATE TABLE "ml_price" (
    "ticker" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "open" DOUBLE PRECISION NOT NULL,
    "high" DOUBLE PRECISION NOT NULL,
    "low" DOUBLE PRECISION NOT NULL,
    "close" DOUBLE PRECISION NOT NULL,
    "volume" DOUBLE PRECISION NOT NULL,
    "closeRaw" DOUBLE PRECISION NOT NULL,
    "divCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "splitFactor" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ml_price_pkey" PRIMARY KEY ("ticker","date")
);

-- CreateTable
CREATE TABLE "ml_macro" (
    "date" TEXT NOT NULL,
    "vix" DOUBLE PRECISION,
    "us10y" DOUBLE PRECISION,

    CONSTRAINT "ml_macro_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "ml_fundamental" (
    "ticker" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "niTtm" DOUBLE PRECISION,
    "revenueTtm" DOUBLE PRECISION,
    "epsTtm" DOUBLE PRECISION,
    "equity" DOUBLE PRECISION,
    "shares" DOUBLE PRECISION,
    "sharesEnd" TEXT,

    CONSTRAINT "ml_fundamental_pkey" PRIMARY KEY ("ticker","date")
);

-- CreateTable
CREATE TABLE "ml_earnings" (
    "ticker" TEXT NOT NULL,
    "reactDate" TEXT NOT NULL,
    "accepted" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ml_earnings_pkey" PRIMARY KEY ("ticker","reactDate")
);

-- CreateTable
CREATE TABLE "daily_run" (
    "date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "step" TEXT NOT NULL DEFAULT 'prices',
    "progress" JSONB NOT NULL DEFAULT '{}',
    "log" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "mailSentAt" TIMESTAMP(3),

    CONSTRAINT "daily_run_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "dl_prediction" (
    "date" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "pUp" DOUBLE PRECISION NOT NULL,
    "pFlat" DOUBLE PRECISION NOT NULL,
    "pDown" DOUBLE PRECISION NOT NULL,
    "hold" BOOLEAN NOT NULL DEFAULT false,
    "holdReason" TEXT,
    "adxRule" BOOLEAN NOT NULL,
    "close" DOUBLE PRECISION NOT NULL,
    "atr" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dl_prediction_pkey" PRIMARY KEY ("date","ticker")
);

-- CreateTable
CREATE TABLE "candidate" (
    "date" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,

    CONSTRAINT "candidate_pkey" PRIMARY KEY ("date","ticker")
);

-- CreateTable
CREATE TABLE "fact_brief" (
    "date" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "brief" JSONB NOT NULL,

    CONSTRAINT "fact_brief_pkey" PRIMARY KEY ("date","ticker")
);

-- CreateTable
CREATE TABLE "agent_opinion" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "analyst" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "stance" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_opinion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debate_summary" (
    "date" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "moderator" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "hallucinationRate" DOUBLE PRECISION NOT NULL,
    "numbersTotal" INTEGER NOT NULL,
    "numbersUnsupported" INTEGER NOT NULL,
    "invalidCitations" INTEGER NOT NULL,
    "calls" INTEGER NOT NULL,
    "elapsedMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debate_summary_pkey" PRIMARY KEY ("date","ticker")
);

-- CreateTable
CREATE TABLE "outcome" (
    "date" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "label" INTEGER NOT NULL,
    "hitDay" INTEGER,
    "exitReturn" DOUBLE PRECISION NOT NULL,
    "resolvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outcome_pkey" PRIMARY KEY ("date","ticker")
);

-- CreateIndex
CREATE INDEX "ml_price_date_idx" ON "ml_price"("date");

-- CreateIndex
CREATE UNIQUE INDEX "agent_opinion_date_ticker_analyst_round_key" ON "agent_opinion"("date", "ticker", "analyst", "round");

-- Supabase REST(anon·authenticated 키)로는 읽지 못하게 RLS 를 켠다. 정책이 없으므로 앱 서버(Prisma, 소유자 권한)만 접근한다.
ALTER TABLE "ml_price" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ml_macro" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ml_fundamental" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ml_earnings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daily_run" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dl_prediction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "candidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fact_brief" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_opinion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "debate_summary" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "outcome" ENABLE ROW LEVEL SECURITY;
