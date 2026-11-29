import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { authOptions } from "../src/lib/auth";

const name = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/").pathname.slice(1);
if (!name.startsWith("sand_multidomain_test")) throw new Error("Use a disposable sand_multidomain_test database.");
const db = new PrismaClient();
async function main() {
  const code = "1234567890abcdef12345678";
  const email = `security-test-${Date.now()}@example.invalid`;
  const password = "fixture-password";
  const user = await db.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 10), role: "SUPER_ADMIN", authenticatorEnabled: true, authenticatorSecret: "JBSWY3DPEHPK3PXP" } });
  await db.authRecoveryCode.create({ data: { userId: user.id, hash: createHash("sha256").update(code).digest("hex") } });
  const provider = (authOptions.providers[0] as unknown as { options: { authorize: (credentials: Record<string, string>, request: unknown) => Promise<unknown> } }).options;
  const credentials = { email, password, expectedRole: "SUPER_ADMIN", authenticatorCode: code };
  const authorized = await provider.authorize(credentials, {});
  assert.ok(authorized);
  assert.equal(await provider.authorize(credentials, {}), null);
  assert.equal(await db.authRecoveryCode.count({ where: { userId: user.id } }), 0);
  const events = await db.adminSecurityEvent.findMany({ where: { userId: user.id } });
  assert.ok(events.some((event) => event.event === "RECOVERY_CODE_USED"));
  const jwt = authOptions.callbacks!.jwt as unknown as (input: Record<string, unknown>) => Promise<{ id: string; role: string; adminSessionId: string }>;
  const token = await jwt({ token: {}, user: authorized });
  assert.ok(token.adminSessionId);
  assert.ok(await jwt({ token }));
  await db.adminSession.update({ where: { id: token.adminSessionId }, data: { revokedAt: new Date() } });
  await assert.rejects(jwt({ token }));
  for (let attempt = 0; attempt < 11; attempt++) assert.equal(await provider.authorize({ ...credentials, password: "wrong" }, {}), null);
  const bucket = await db.loginAttemptBucket.findUnique({ where: { key: createHash("sha256").update(email).digest("hex") } });
  assert.equal(bucket?.count, 12);
  console.log("Recovery code, security logging, session revocation, and persistent login throttling passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
