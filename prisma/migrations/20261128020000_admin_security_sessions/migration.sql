CREATE TABLE "AdminSession" ("id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3));
CREATE INDEX "AdminSession_userId_revokedAt_idx" ON "AdminSession"("userId", "revokedAt");
CREATE INDEX "AdminSession_expiresAt_idx" ON "AdminSession"("expiresAt");
CREATE TABLE "LoginAttemptBucket" ("key" TEXT PRIMARY KEY, "count" INTEGER NOT NULL, "resetAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "LoginAttemptBucket_resetAt_idx" ON "LoginAttemptBucket"("resetAt");
CREATE TABLE "DomainHealthAlert" ("id" TEXT PRIMARY KEY, "domainId" TEXT NOT NULL, "hostString" TEXT NOT NULL, "fromState" TEXT NOT NULL, "toState" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "acknowledgedAt" TIMESTAMP(3));
CREATE INDEX "DomainHealthAlert_createdAt_idx" ON "DomainHealthAlert"("createdAt");
CREATE INDEX "DomainHealthAlert_acknowledgedAt_idx" ON "DomainHealthAlert"("acknowledgedAt");
