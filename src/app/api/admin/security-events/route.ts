import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const events = await prisma.adminSecurityEvent.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, userId: true, event: true, target: true, createdAt: true } });
  const users = await prisma.user.findMany({ where: { id: { in: events.flatMap((event) => event.userId ? [event.userId] : []) } }, select: { id: true, email: true } });
  const names = new Map(users.map((user) => [user.id, user.email]));
  return noStoreJson(events.map((event) => ({ ...event, actor: event.userId ? names.get(event.userId) ?? "Former admin" : "Unknown" })));
}
