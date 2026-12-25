ALTER TYPE "Role" ADD VALUE 'ADMIN' BEFORE 'STUDENT';
ALTER TABLE "User" ADD COLUMN "temporaryUntil" TIMESTAMP(3), ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "StudentProfile" ADD COLUMN "section" TEXT;
ALTER TABLE "StaffProfile" ADD COLUMN "department" TEXT;
CREATE TABLE "Department" ("name" TEXT PRIMARY KEY, "active" BOOLEAN NOT NULL DEFAULT true);
INSERT INTO "Department" ("name") SELECT DISTINCT "department" FROM "StudentProfile" ON CONFLICT DO NOTHING;
INSERT INTO "Department" ("name") VALUES ('Sports') ON CONFLICT DO NOTHING;
CREATE TABLE "ImportBatch" (
 "id" TEXT PRIMARY KEY, "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "fileName" TEXT NOT NULL, "kind" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "created" INTEGER NOT NULL, "updated" INTEGER NOT NULL, "rejected" INTEGER NOT NULL
);
CREATE INDEX "ImportBatch_actorId_createdAt_idx" ON "ImportBatch"("actorId","createdAt");
CREATE TABLE "ImportRecord" (
 "batchId" TEXT NOT NULL REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "row" INTEGER NOT NULL, "identifier" TEXT NOT NULL, "result" TEXT NOT NULL, "message" TEXT NOT NULL,
 PRIMARY KEY ("batchId","row")
);
CREATE UNIQUE INDEX "AcademicYear_single_current" ON "AcademicYear" ("isCurrent") WHERE "isCurrent";
