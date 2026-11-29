import { isIP } from "node:net";
import { connect } from "node:tls";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { checkDomainDns } from "@/lib/domain-dns";
import { noStoreJson } from "@/lib/no-store";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const domain = await prisma.domain.findFirst({ where: { id, isGlobal: true }, select: { hostString: true } });
  if (!domain) return noStoreJson({ error: "Domain not found." }, { status: 404 });
  const dns = await checkDomainDns(domain.hostString);
  if (dns.state !== "PASS") return noStoreJson({ status: "unavailable", message: "Check DNS first; it must point to the platform." });
  const target = [dns.expectedA, dns.expectedAaaa].find((address) => address && isIP(address) && [...dns.aRecords, ...dns.aaaaRecords].includes(address));
  if (!target) return noStoreJson({ status: "unavailable", message: "Configure a matching PUBLIC_SERVER_IP or PUBLIC_SERVER_IPV6 to check certificates." });
  const result = await new Promise<{ status: string; message: string; validTo?: string }>((resolve) => {
    const socket = connect({ host: target, port: 443, servername: domain.hostString, rejectUnauthorized: true, timeout: 5000 });
    let settled = false;
    const finish = (value: { status: string; message: string; validTo?: string }) => { if (settled) return; settled = true; socket.destroy(); resolve(value); };
    socket.once("secureConnect", () => { const cert = socket.getPeerCertificate(); if (!cert.valid_to) return finish({ status: "unavailable", message: "Certificate details unavailable." }); finish({ status: "valid", message: "Certificate is valid for this domain.", validTo: new Date(cert.valid_to).toISOString() }); });
    socket.once("error", () => finish({ status: "error", message: "TLS connection or certificate validation failed." }));
    socket.once("timeout", () => finish({ status: "error", message: "TLS check timed out." }));
  });
  return noStoreJson(result);
}
