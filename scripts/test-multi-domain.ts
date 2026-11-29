import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { linkAccessWhere, publicLinkAccessWhere } from "../src/lib/tenant-access";

// Run only against a disposable database populated with the migration fixture.
const databaseName = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/").pathname.slice(1);
if (!databaseName.startsWith("sand_multidomain_test")) throw new Error("This test must run against a disposable sand_multidomain_test database.");
const db = new PrismaClient();
async function main() {
  const assignments = await db.tenantDomainAssignment.findMany({ orderBy: { userId: "asc" } });
  assert.equal(assignments.length, 2);
  assert.equal(assignments[0].expiresAt?.toISOString(), "2030-01-01T00:00:00.000Z");
  assert.equal(assignments[1].domainId, "d1");
  await db.domain.create({ data: { id: "d2", hostString: "second.test", status: "ACTIVE", isGlobal: true } });
  await db.tenantDomainAssignment.create({ data: { userId: "u1", domainId: "d2" } });
  await db.link.create({ data: { id: "l2", userId: "u1", domainId: "d2", slug: "second", destinationUrl: "https://example.com" } });
  await db.link.create({ data: { id: "l3", userId: "u2", domainId: "d1", slug: "third", destinationUrl: "https://example.com" } });
  await db.linkSlugAlias.create({ data: { id: "a1", linkId: "l2", domainId: "d2", slug: "previous", expiresAt: new Date("2030-01-01T00:00:00Z") } });
  assert.equal(await db.link.count({ where: { userId: "u1", ...linkAccessWhere("u1") } }), 2);
  assert.equal(await db.link.count({ where: { userId: "u2", ...linkAccessWhere("u2") } }), 1);
  assert.equal(await db.link.count({ where: { id: "l3", userId: "u1", ...linkAccessWhere("u1") } }), 0);
  assert.equal(await db.link.count({ where: { id: "l2", ...publicLinkAccessWhere("second.test") } }), 1);
  assert.equal(await db.linkSlugAlias.count({ where: { id: "a1", link: publicLinkAccessWhere("second.test") } }), 1);
  await db.tenantDomainAssignment.delete({ where: { userId_domainId: { userId: "u1", domainId: "d2" } } });
  assert.equal(await db.link.count({ where: { id: "l2", ...publicLinkAccessWhere("second.test") } }), 0);
  assert.equal(await db.linkSlugAlias.count({ where: { id: "a1", link: publicLinkAccessWhere("second.test") } }), 0);
  assert.equal(await db.link.count({ where: { id: "l3", ...publicLinkAccessWhere("shared.test") } }), 1);
  await db.tenantDomainAssignment.update({ where: { userId_domainId: { userId: "u2", domainId: "d1" } }, data: { expiresAt: new Date("2000-01-01T00:00:00Z") } });
  assert.equal(await db.link.count({ where: { id: "l3", ...publicLinkAccessWhere("shared.test") } }), 0);
  console.log("Migration backfill, shared domains, tenant isolation, removal, and expiry passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
