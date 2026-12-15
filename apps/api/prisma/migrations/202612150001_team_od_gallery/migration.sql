ALTER TABLE "Application" ADD COLUMN "competitionId" TEXT, ADD COLUMN "batchId" TEXT;
ALTER TABLE "Application" ADD CONSTRAINT "Application_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Application_competitionId_batchId_idx" ON "Application"("competitionId","batchId");

CREATE TABLE "CompetitionPhoto" (
  "id" TEXT PRIMARY KEY,
  "competitionId" TEXT NOT NULL REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "storageKey" TEXT NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CompetitionPhoto_storageKey_key" ON "CompetitionPhoto"("storageKey");
CREATE INDEX "CompetitionPhoto_competitionId_createdAt_idx" ON "CompetitionPhoto"("competitionId","createdAt");
