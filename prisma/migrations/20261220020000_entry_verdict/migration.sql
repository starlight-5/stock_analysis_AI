-- AlterTable
ALTER TABLE "dl_prediction" ADD COLUMN     "verdict" TEXT,
ADD COLUMN     "verdictReasons" JSONB,
ADD COLUMN     "verdictVersion" TEXT;
