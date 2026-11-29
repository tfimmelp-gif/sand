CREATE TABLE "DomainDnsCheck" (
  "domainId" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "result" JSONB NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DomainDnsCheck_pkey" PRIMARY KEY ("domainId")
);
CREATE INDEX "DomainDnsCheck_checkedAt_idx" ON "DomainDnsCheck"("checkedAt");
ALTER TABLE "DomainDnsCheck" ADD CONSTRAINT "DomainDnsCheck_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "AdminSecurityEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "event" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminSecurityEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminSecurityEvent_createdAt_idx" ON "AdminSecurityEvent"("createdAt");
CREATE TABLE "AuthRecoveryCode" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  CONSTRAINT "AuthRecoveryCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AuthRecoveryCode_userId_hash_key" ON "AuthRecoveryCode"("userId", "hash");
ALTER TABLE "AuthRecoveryCode" ADD CONSTRAINT "AuthRecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
