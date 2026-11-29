import { prisma } from "@/lib/prisma";
import { checkDomainDns } from "@/lib/domain-dns";

export async function checkAndSaveDomainDns(domain: { id: string; hostString: string }) {
  const result = await checkDomainDns(domain.hostString);
  await prisma.$transaction(async (tx) => {
    const health = (state: string) => state === "PASS" ? "healthy" : state === "DNS_MISMATCH" || state === "NOT_RESOLVED" ? "failing" : "unknown";
    const previous = await tx.domainDnsCheck.findUnique({ where: { domainId: domain.id }, select: { lastDecisiveState: true } });
    const lastDecisiveState = health(result.state) === "unknown" ? previous?.lastDecisiveState ?? null : result.state;
    await tx.domainDnsCheck.upsert({ where: { domainId: domain.id }, create: { domainId: domain.id, state: result.state, lastDecisiveState, result, checkedAt: new Date(result.checkedAt) }, update: { state: result.state, lastDecisiveState, result, checkedAt: new Date(result.checkedAt) } });
    if (previous?.lastDecisiveState && health(result.state) !== "unknown" && health(previous.lastDecisiveState) !== health(result.state)) {
      await tx.domainHealthAlert.create({ data: { domainId: domain.id, hostString: domain.hostString, fromState: previous.lastDecisiveState, toState: result.state } });
    }
  });
  return result;
}

export async function checkDueDomains(now = new Date()) {
  const cutoff = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const domains = await prisma.domain.findMany({ where: { isGlobal: true, OR: [{ dnsCheck: null }, { dnsCheck: { checkedAt: { lt: cutoff } } }] }, select: { id: true, hostString: true }, take: 10, orderBy: { createdAt: "asc" } });
  const results = await Promise.allSettled(domains.map(checkAndSaveDomainDns));
  return { checked: results.filter((result) => result.status === "fulfilled").length, failed: results.filter((result) => result.status === "rejected").length };
}
