ALTER TABLE "Application" ADD COLUMN "verificationHash" TEXT, ADD COLUMN "approvalDigest" TEXT;
CREATE UNIQUE INDEX "Application_verificationHash_key" ON "Application"("verificationHash");
