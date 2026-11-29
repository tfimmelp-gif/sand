import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { authOptions } from "@/lib/auth";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";
import { verifyTotp } from "@/lib/totp";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  if (!session.adminSessionId) return new NextResponse("Forbidden", { status: 403 });
  const sessions = await prisma.adminSession.findMany({ where: { userId: session.user.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" }, select: { id: true, createdAt: true, lastSeenAt: true, expiresAt: true } });
  return noStoreJson(sessions.map((entry) => ({ ...entry, current: entry.id === session.adminSessionId })));
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  if (!session.adminSessionId) return new NextResponse("Forbidden", { status: 403 });
  const { sessionId, allOthers, password, code } = await req.json().catch(() => ({})) as { sessionId?: string; allOthers?: boolean; password?: string; code?: string };
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true, authenticatorEnabled: true, authenticatorSecret: true } });
  if (!user || !password || !(await bcrypt.compare(password, user.passwordHash)) || (user.authenticatorEnabled && !verifyTotp(code, user.authenticatorSecret))) return noStoreJson({ error: "Reauthentication failed." }, { status: 403 });
  if (!sessionId && !allOthers) return noStoreJson({ error: "Choose a session." }, { status: 400 });
  const where = allOthers ? { userId: session.user.id, id: { not: session.adminSessionId }, revokedAt: null } : { userId: session.user.id, id: sessionId, revokedAt: null };
  const result = await prisma.adminSession.updateMany({ where, data: { revokedAt: new Date() } });
  await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, event: "SESSION_REVOKED" } }).catch(() => undefined);
  return noStoreJson({ revoked: result.count });
}
