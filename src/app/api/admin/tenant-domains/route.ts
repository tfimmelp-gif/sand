import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { parseExpiryInput } from "@/lib/expiration";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const { userId, domainId, expiryBundle } = await req.json() as { userId?: string; domainId?: string; expiryBundle?: string };
  if (!userId || !domainId) return NextResponse.json({ error: "Tenant and domain are required." }, { status: 400 });
  if (expiryBundle && !["none", "1w", "2w", "1m", "3m"].includes(expiryBundle)) return NextResponse.json({ error: "Invalid expiry bundle." }, { status: 400 });
  const [user, domain] = await Promise.all([
    prisma.user.findFirst({ where: { id: userId, role: "WORKSPACE_USER" }, select: { id: true } }),
    prisma.domain.findFirst({ where: { id: domainId, isGlobal: true, status: "ACTIVE" }, select: { id: true } }),
  ]);
  if (!user || !domain) return NextResponse.json({ error: "Choose a valid tenant and active global domain." }, { status: 400 });
  const expiresAt = parseExpiryInput({ expiryBundle });
  const assignment = await prisma.tenantDomainAssignment.upsert({ where: { userId_domainId: { userId, domainId } }, create: { userId, domainId, expiresAt }, update: { expiresAt } });
  await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, target: `Tenant ${userId}; domain ${domainId}`, event: "DOMAIN_ASSIGNED" } }).catch(() => undefined);
  return NextResponse.json(assignment);
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const { userId, domainId } = await req.json() as { userId?: string; domainId?: string };
  if (!userId || !domainId) return NextResponse.json({ error: "Tenant and domain are required." }, { status: 400 });
  await prisma.$transaction([
    prisma.tenantDomainAssignment.deleteMany({ where: { userId, domainId } }),
    prisma.user.updateMany({ where: { id: userId, assignedDomainId: domainId }, data: { assignedDomainId: null, assignedDomainExpiresAt: null } }),
  ]);
  await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, target: `Tenant ${userId}; domain ${domainId}`, event: "DOMAIN_UNASSIGNED" } }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
