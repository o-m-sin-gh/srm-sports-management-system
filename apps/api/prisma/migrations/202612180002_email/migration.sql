CREATE TABLE "EmailJob" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "due" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3)
);
CREATE INDEX "EmailJob_due_idx" ON "EmailJob" ("due");
CREATE INDEX "EmailJob_userId_kind_createdAt_idx" ON "EmailJob" ("userId", "kind", "createdAt");
