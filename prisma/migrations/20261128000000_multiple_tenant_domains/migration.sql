CREATE TABLE "TenantDomainAssignment" (
    "userId" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TenantDomainAssignment_pkey" PRIMARY KEY ("userId", "domainId")
);

CREATE INDEX "TenantDomainAssignment_domainId_idx" ON "TenantDomainAssignment"("domainId");
CREATE INDEX "TenantDomainAssignment_expiresAt_idx" ON "TenantDomainAssignment"("expiresAt");
ALTER TABLE "TenantDomainAssignment" ADD CONSTRAINT "TenantDomainAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TenantDomainAssignment" ADD CONSTRAINT "TenantDomainAssignment_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;
INSERT INTO "TenantDomainAssignment" ("userId", "domainId", "expiresAt")
SELECT "id", "assignedDomainId", "assignedDomainExpiresAt" FROM "User" WHERE "assignedDomainId" IS NOT NULL;
