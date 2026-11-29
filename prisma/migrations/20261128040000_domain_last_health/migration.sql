ALTER TABLE "DomainDnsCheck" ADD COLUMN "lastDecisiveState" TEXT;
UPDATE "DomainDnsCheck" SET "lastDecisiveState" = "state" WHERE "state" IN ('PASS', 'DNS_MISMATCH', 'NOT_RESOLVED');
