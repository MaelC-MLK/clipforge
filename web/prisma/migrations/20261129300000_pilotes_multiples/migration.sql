-- Plusieurs pilotes par compte : l'ancien pilote garde l'identifiant de son utilisateur.
ALTER TABLE "Autopilot" DROP CONSTRAINT "Autopilot_pkey";
ALTER TABLE "Autopilot" ADD COLUMN "id" TEXT;
UPDATE "Autopilot" SET "id" = "userId";
ALTER TABLE "Autopilot" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "Autopilot" ADD CONSTRAINT "Autopilot_pkey" PRIMARY KEY ("id");
ALTER TABLE "Autopilot" ADD COLUMN "name" TEXT NOT NULL DEFAULT '',
ADD COLUMN "clipIds" TEXT[];

-- CreateIndex
CREATE INDEX "Autopilot_userId_idx" ON "Autopilot"("userId");
