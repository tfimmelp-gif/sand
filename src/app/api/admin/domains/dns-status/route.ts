import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkAndSaveDomainDns } from "@/lib/domain-monitor";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden. Please log in as a super admin." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const domainId = searchParams.get("id") ?? "";

  if (!domainId) {
    return noStoreJson({ error: "Domain ID is required." }, { status: 400 });
  }

  const domain = await prisma.domain.findFirst({
    where: { id: domainId, isGlobal: true },
    select: { id: true, hostString: true },
  });

  if (!domain) {
    return noStoreJson({ error: "Global domain not found." }, { status: 404 });
  }

  return noStoreJson(await checkAndSaveDomainDns(domain));
}
