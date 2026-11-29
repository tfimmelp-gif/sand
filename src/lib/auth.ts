import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { createHash, randomUUID } from "node:crypto";

import { isExpired } from "@/lib/expiration";
import { prisma } from "@/lib/prisma";
import { verifyTotp } from "@/lib/totp";

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        expectedRole: { label: "Expected Role", type: "text" },
        authenticatorCode: { label: "Authenticator Code", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const rateKey = createHash("sha256").update(credentials.email.trim().toLowerCase()).digest("hex");
        const now = new Date();
        const resetAt = new Date(now.getTime() + 15 * 60_000);
        const buckets = await prisma.$queryRaw<Array<{ count: number }>>`INSERT INTO "LoginAttemptBucket" ("key", "count", "resetAt") VALUES (${rateKey}, 1, ${resetAt}) ON CONFLICT ("key") DO UPDATE SET "count" = CASE WHEN "LoginAttemptBucket"."resetAt" <= ${now} THEN 1 ELSE "LoginAttemptBucket"."count" + 1 END, "resetAt" = CASE WHEN "LoginAttemptBucket"."resetAt" <= ${now} THEN ${resetAt} ELSE "LoginAttemptBucket"."resetAt" END RETURNING "count"`;
        if (buckets[0].count > 10) return null;

        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
        });

        if (!user) {
          return null;
        }

        const isPasswordValid = await bcrypt.compare(credentials.password, user.passwordHash);

        if (!isPasswordValid) {
          if (user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: user.id, event: "LOGIN_FAILED" } }).catch(() => undefined);
          return null;
        }

        if (credentials.expectedRole && user.role !== credentials.expectedRole) {
          return null;
        }

        if (user.authenticatorEnabled && !verifyTotp(credentials.authenticatorCode, user.authenticatorSecret)) {
          const code = credentials.authenticatorCode?.trim().toLowerCase() ?? "";
          const used = /^[a-f0-9]{24}$/.test(code) ? await prisma.authRecoveryCode.deleteMany({ where: { userId: user.id, hash: createHash("sha256").update(code).digest("hex") } }) : { count: 0 };
          if (!used.count) {
            if (user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: user.id, event: "LOGIN_FAILED" } }).catch(() => undefined);
            return null;
          }
          if (user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: user.id, event: "RECOVERY_CODE_USED" } }).catch(() => undefined);
        }

        if (user.role === "WORKSPACE_USER" && (!user.tenantAccessActive || isExpired(user.tenantAccessExpiresAt))) {
          return null;
        }

        await prisma.loginAttemptBucket.deleteMany({ where: { key: rateKey } });
        if (user.role === "SUPER_ADMIN") await prisma.adminSecurityEvent.create({ data: { userId: user.id, event: "LOGIN_SUCCESS" } }).catch(() => undefined);
        return {
          id: user.id,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        if (user.role === "SUPER_ADMIN") {
          token.adminSessionId = randomUUID();
          await prisma.adminSession.create({ data: { id: token.adminSessionId, userId: user.id, expiresAt: new Date(Date.now() + 12 * 60 * 60_000) } });
        }
      }
      if (token.role === "SUPER_ADMIN") {
        if (!token.adminSessionId) throw new Error("Admin session is no longer valid.");
        const now = new Date();
        const session = await prisma.adminSession.findFirst({ where: { id: token.adminSessionId, userId: token.id, revokedAt: null, expiresAt: { gt: now } }, select: { lastSeenAt: true } });
        if (!session) throw new Error("Admin session is no longer valid.");
        if (now.getTime() - session.lastSeenAt.getTime() > 60_000) await prisma.adminSession.updateMany({ where: { id: token.adminSessionId, revokedAt: null }, data: { lastSeenAt: now } });
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id;
        session.user.role = token.role;
        if (token.role === "SUPER_ADMIN") session.adminSessionId = token.adminSessionId;
      }
      return session;
    },
  },
  events: {
    async signOut({ token }) {
      if (token?.adminSessionId) await prisma.adminSession.updateMany({ where: { id: token.adminSessionId, userId: token.id, revokedAt: null }, data: { revokedAt: new Date() } });
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
  },
  secret: process.env.NEXTAUTH_SECRET,
};
