import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import type { TLSSocket } from "node:tls";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { checkDomainDns, isCloudflareProxyIp } from "@/lib/domain-dns";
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
  if (dns.state !== "PASS" && dns.state !== "PROXY_DETECTED") return noStoreJson({ status: "unavailable", message: "Check DNS first; the destination must be verified before testing HTTPS." });
  const target = dns.state === "PROXY_DETECTED"
    ? [...dns.aRecords, ...dns.aaaaRecords].find(isCloudflareProxyIp)
    : [dns.expectedA, dns.expectedAaaa].find((address) => address && isIP(address) && [...dns.aRecords, ...dns.aaaaRecords].includes(address));
  if (!target) return noStoreJson({ status: "unavailable", message: "Configure a matching PUBLIC_SERVER_IP or PUBLIC_SERVER_IPV6 to check certificates." });
  const result = await new Promise<{ status: string; message: string; validTo?: string }>((resolve) => {
    let settled = false;
    const finish = (value: { status: string; message: string; validTo?: string }) => { if (settled) return; settled = true; resolve(value); };
    const req = httpsRequest({ host: target, port: 443, servername: domain.hostString, headers: { Host: domain.hostString }, method: "HEAD", path: "/", rejectUnauthorized: true, timeout: 5000 }, (response) => {
      const cert = (response.socket as TLSSocket).getPeerCertificate();
      const validTo = cert.valid_to ? new Date(cert.valid_to).toISOString() : undefined;
      const code = response.statusCode ?? 0;
      response.resume();
      if (code >= 500 || !code) return finish({ status: "error", message: `HTTPS server returned HTTP ${code || "unknown"}.`, validTo });
      finish({ status: "valid", message: dns.state === "PROXY_DETECTED" ? `Cloudflare HTTPS responded (HTTP ${code}) with a valid certificate. The origin address and individual link still need verification.` : `HTTPS responded (HTTP ${code}) with a valid certificate. Check the individual link separately.`, validTo });
    });
    req.once("error", () => finish({ status: "error", message: "HTTPS connection or certificate validation failed." }));
    req.once("timeout", () => { req.destroy(); finish({ status: "error", message: "HTTPS check timed out." }); });
    req.end();
  });
  return noStoreJson(result);
}
