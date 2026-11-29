-- AlterTable
ALTER TABLE "User" ADD COLUMN "brandTemplateId" TEXT,
ADD COLUMN "weeklyDigest" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "digestAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Clip" ADD COLUMN "score" INTEGER;

-- CreateTable
CREATE TABLE "Autopilot" (
    "userId" TEXT NOT NULL,
    "on" BOOLEAN NOT NULL DEFAULT false,
    "accountIds" TEXT[],
    "rule" JSONB NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Autopilot_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "Autopilot" ADD CONSTRAINT "Autopilot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
