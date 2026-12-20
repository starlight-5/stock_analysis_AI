-- CreateTable
CREATE TABLE "strategy_daily" (
    "asOfDate" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "strategy" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "signal" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "strategy_daily_pkey" PRIMARY KEY ("asOfDate","ticker")
);

-- CreateIndex
CREATE INDEX "strategy_daily_ticker_asOfDate_idx" ON "strategy_daily"("ticker", "asOfDate");
