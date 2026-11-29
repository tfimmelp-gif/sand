import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTenantAccess } from "@/lib/tenant-access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return new NextResponse("Unauthenticated", { status: 401 });
  if (session.user.role !== "WORKSPACE_USER") return new NextResponse("Forbidden", { status: 403 });
  const access = await getTenantAccess(session.user.id);
  if (!access.allowed) return new NextResponse("Forbidden", { status: 403 });

  const data = await prisma.$transaction(async (db) => {
    const user = await db.user.findUniqueOrThrow({
      where: { id: session.user.id },
      select: { email: true, createdAt: true, tenantAccessActive: true, tenantAccessExpiresAt: true, autoRotationEnabled: true, autoRotationMode: true, autoRotationIntervalHours: true, nextAutoRotationAt: true, lastAutoRotationAt: true },
    });
    const assignments = await db.tenantDomainAssignment.findMany({
      where: { userId: session.user.id },
      include: { domain: { select: { id: true, hostString: true, status: true } } },
    });
    const links = await db.link.findMany({
      where: { userId: session.user.id },
      include: { domain: { select: { id: true, hostString: true, status: true } }, slugAliases: true, metricSummary: true, clicks: true, activities: true },
    });
    const presets = await db.linkPagePreset.findMany({
      where: { key: { in: [...new Set(links.map((link) => link.indexPagePreset))] } },
      include: { files: true },
    });
    return { user, assignments, links, presets };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

  const generatedAt = new Date();
  return new NextResponse(JSON.stringify({ format: "tenant-workspace-backup", version: 1, generatedAt, ...data }, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="workspace-backup-${generatedAt.toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
