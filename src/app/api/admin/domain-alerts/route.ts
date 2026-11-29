import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const alerts = await prisma.domainHealthAlert.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return noStoreJson(alerts);
}

export async function PATCH(req: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const { id } = await req.json().catch(() => ({})) as { id?: string };
  if (!id) return noStoreJson({ error: "Choose an alert." }, { status: 400 });
  await prisma.domainHealthAlert.updateMany({ where: { id, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
  return noStoreJson({ ok: true });
}
