import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

import { authOptions } from "@/lib/auth";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/totp";

export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session) {
    return new NextResponse("Unauthenticated", { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      email: true,
      authenticatorEnabled: true,
      authenticatorSecret: true,
    },
  });

  if (!user) {
    return new NextResponse("Unauthenticated", { status: 401 });
  }

  return noStoreJson({
    enabled: user.authenticatorEnabled,
    secret: user.authenticatorEnabled ? null : user.authenticatorSecret,
    otpauthUrl:
      !user.authenticatorEnabled && user.authenticatorSecret
        ? totpUri({ account: user.email, secret: user.authenticatorSecret })
        : null,
  });
}

export async function POST() {
  const session = await getServerSession(authOptions);

  if (!session) {
    return new NextResponse("Unauthenticated", { status: 401 });
  }

  const current = await prisma.user.findUnique({ where: { id: session.user.id }, select: { authenticatorEnabled: true } });
  if (!current || current.authenticatorEnabled) return noStoreJson({ error: "Disable the current authenticator before starting setup." }, { status: 400 });
  const secret = generateTotpSecret();
  const updated = await prisma.user.updateMany({ where: { id: session.user.id, authenticatorEnabled: false }, data: { authenticatorSecret: secret } });
  if (!updated.count) return noStoreJson({ error: "Authenticator is already enabled." }, { status: 400 });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { email: true, authenticatorSecret: true } });

  return noStoreJson({
    enabled: false,
    secret: user.authenticatorSecret,
    otpauthUrl: totpUri({ account: user.email, secret }),
  });
}

export async function PATCH(req: Request) {
  const session = await getServerSession(authOptions);

  if (!session) {
    return new NextResponse("Unauthenticated", { status: 401 });
  }

  const { code } = (await req.json().catch(() => ({}))) as { code?: string };
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      authenticatorSecret: true,
      authenticatorEnabled: true,
    },
  });

  if (user?.authenticatorEnabled) return noStoreJson({ error: "Authenticator is already enabled." }, { status: 400 });
  if (!user?.authenticatorSecret || !verifyTotp(code, user.authenticatorSecret)) {
    return noStoreJson({ error: "Authenticator code is invalid." }, { status: 400 });
  }

  const recoveryCodes = Array.from({ length: 8 }, () => randomBytes(12).toString("hex"));
  const enabled = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({ where: { id: session.user.id, authenticatorEnabled: false, authenticatorSecret: user.authenticatorSecret }, data: { authenticatorEnabled: true } });
    if (!updated.count) return false;
    await tx.authRecoveryCode.deleteMany({ where: { userId: session.user.id } });
    await tx.authRecoveryCode.createMany({ data: recoveryCodes.map((code) => ({ userId: session.user.id, hash: createHash("sha256").update(code).digest("hex") })) });
    return true;
  });
  if (!enabled) return noStoreJson({ error: "Authenticator setup changed. Please try again." }, { status: 409 });

  if (session.user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, event: "AUTHENTICATOR_ENABLED" } }).catch(() => undefined);

  return noStoreJson({ enabled: true, recoveryCodes });
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);

  if (!session) {
    return new NextResponse("Unauthenticated", { status: 401 });
  }

  const { code, password } = (await req.json().catch(() => ({}))) as { code?: string; password?: string };
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      authenticatorEnabled: true,
      authenticatorSecret: true,
      passwordHash: true,
    },
  });

  if (!user || !password || !(await bcrypt.compare(password, user.passwordHash))) return noStoreJson({ error: "Current password is incorrect." }, { status: 400 });

  if (user?.authenticatorEnabled && !verifyTotp(code, user.authenticatorSecret)) {
    return noStoreJson({ error: "Authenticator code is invalid." }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: session.user.id }, data: { authenticatorEnabled: false, authenticatorSecret: null } }),
    prisma.authRecoveryCode.deleteMany({ where: { userId: session.user.id } }),
  ]);

  if (session.user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, event: "AUTHENTICATOR_DISABLED" } }).catch(() => undefined);

  return noStoreJson({ enabled: false });
}

export async function PUT(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return new NextResponse("Unauthenticated", { status: 401 });
  const { code, password } = await req.json().catch(() => ({})) as { code?: string; password?: string };
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true, authenticatorEnabled: true, authenticatorSecret: true } });
  if (!user?.authenticatorEnabled || !password || !(await bcrypt.compare(password, user.passwordHash)) || !verifyTotp(code, user.authenticatorSecret)) return noStoreJson({ error: "Current password or authenticator code is invalid." }, { status: 403 });
  const recoveryCodes = Array.from({ length: 8 }, () => randomBytes(12).toString("hex"));
  await prisma.$transaction(async (tx) => {
    await tx.authRecoveryCode.deleteMany({ where: { userId: session.user.id } });
    await tx.authRecoveryCode.createMany({ data: recoveryCodes.map((recoveryCode) => ({ userId: session.user.id, hash: createHash("sha256").update(recoveryCode).digest("hex") })) });
  });
  if (session.user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: session.user.id, event: "RECOVERY_CODES_REPLACED" } }).catch(() => undefined);
  return noStoreJson({ enabled: true, recoveryCodes });
}
