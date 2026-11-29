import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "SUPER_ADMIN") {
    return noStoreJson({ error: "Forbidden. Please log in as a super admin." }, { status: 403 });
  }

  const { id } = await context.params;
  const domain = await prisma.domain.findFirst({
    where: { id, isGlobal: true },
    select: {
      id: true,
      hostString: true,
      _count: { select: { links: true, tenantAssignments: true } },
    },
  });

  if (!domain) {
    return noStoreJson({ error: "Global domain not found." }, { status: 404 });
  }

  const blockers: string[] = [];
  if (domain._count.links > 0) blockers.push(`${domain._count.links} link${domain._count.links === 1 ? "" : "s"}`);
  if (domain._count.tenantAssignments > 0) blockers.push(`${domain._count.tenantAssignments} tenant assignment${domain._count.tenantAssignments === 1 ? "" : "s"}`);

  if (blockers.length > 0) {
    return noStoreJson(
      { error: `Cannot delete ${domain.hostString}. Remove ${blockers.join(" and ")} first.` },
      { status: 409 },
    );
  }

  await prisma.domain.delete({ where: { id: domain.id } });
  await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, target: domain.hostString, event: "DOMAIN_DELETED" } }).catch(() => undefined);
  return noStoreJson({ ok: true, id: domain.id });
}
