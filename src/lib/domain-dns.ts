import { isIP } from "node:net";
import { Resolver } from "node:dns/promises";
import { normalizeHost } from "@/lib/domains";

export type DomainDnsState = "PASS" | "DNS_MISMATCH" | "NOT_RESOLVED" | "CONFIGURATION_MISSING" | "CHECK_ERROR";
export type DomainDnsStatus = {
  domain: string;
  state: DomainDnsState;
  expectedA: string | null;
  expectedAaaa: string | null;
  expectedCname: string | null;
  aRecords: string[];
  aaaaRecords: string[];
  cnameRecords: string[];
  resolves: boolean;
  pointsToServer: boolean;
  recommendedRecord: string;
  message: string;
  checkedAt: string;
};

type DnsAnswer = PromiseSettledResult<string[]>;
type DnsEvaluation = {
  host: string;
  expectedA: string | null;
  expectedAaaa: string | null;
  expectedCname: string | null;
  aResult: DnsAnswer;
  aaaaResult: DnsAnswer;
  cnameResult: DnsAnswer;
  checkedAt: string;
};

function unique(values: string[]) { return [...new Set(values)]; }
function canonicalIp(value: string) {
  if (isIP(value) !== 6) return value;
  try { return new URL(`http://[${value}]/`).hostname.slice(1, -1); } catch { return value.toLowerCase(); }
}
function configuredIp(value: string | undefined, version: 4 | 6) {
  const candidate = value?.trim() ?? "";
  if (!candidate || isIP(candidate) !== version) return null;
  if (version === 4 && (/^192\.0\.2\./.test(candidate) || /^198\.51\.100\./.test(candidate) || /^203\.0\.113\./.test(candidate))) return null;
  return canonicalIp(candidate);
}
function configuredCname() {
  const candidate = normalizeHost(process.env.PLATFORM_CNAME_TARGET ?? process.env.NEXT_PUBLIC_APP_DOMAIN ?? "").replace(/\.$/, "");
  return candidate && candidate !== "yourplatform.com" ? candidate : null;
}
function lookupFailed(result: DnsAnswer) {
  if (result.status === "fulfilled") return false;
  const code = (result.reason as NodeJS.ErrnoException | undefined)?.code;
  return code !== "ENODATA" && code !== "ENOTFOUND" && code !== "ENOENT";
}

export function evaluateDomainDns(input: DnsEvaluation): DomainDnsStatus {
  const { host, expectedA, expectedAaaa, expectedCname, aResult, aaaaResult, cnameResult, checkedAt } = input;
  const aRecords = aResult.status === "fulfilled" ? unique(aResult.value) : [];
  const aaaaRecords = aaaaResult.status === "fulfilled" ? unique(aaaaResult.value.map(canonicalIp)) : [];
  const cnameRecords = cnameResult.status === "fulfilled" ? unique(cnameResult.value.map((value) => normalizeHost(value).replace(/\.$/, ""))) : [];
  const resolves = aRecords.length > 0 || aaaaRecords.length > 0 || cnameRecords.length > 0;
  const matchingA = Boolean(expectedA && aRecords.includes(expectedA));
  const matchingAaaa = Boolean(expectedAaaa && aaaaRecords.includes(canonicalIp(expectedAaaa)));
  const matchingCname = Boolean(expectedCname && cnameRecords.includes(expectedCname));
  const pointsToServer = matchingA || matchingAaaa || matchingCname;
  const hasLookupError = [aResult, aaaaResult, cnameResult].some(lookupFailed);
  const unexpectedA = Boolean(expectedA && aRecords.some((address) => address !== expectedA));
  const unexpectedAaaa = Boolean(expectedAaaa && aaaaRecords.some((address) => address !== canonicalIp(expectedAaaa)));
  const recommendedRecord = host.split(".").length > 2 ? "CNAME or A/AAAA" : "A or AAAA";
  let state: DomainDnsState;
  let message: string;

  if (hasLookupError) {
    state = "CHECK_ERROR";
    message = "The DNS resolver did not complete every lookup. Retry the check and inspect the server's DNS connectivity; this result does not prove the domain is down.";
  } else if (!resolves) {
    state = "NOT_RESOLVED";
    message = "No A, AAAA, or CNAME records were returned. Check the hostname, DNS zone, and nameservers.";
  } else if (!expectedA && !expectedAaaa && !expectedCname) {
    state = "CONFIGURATION_MISSING";
    message = "DNS records exist, but the platform has no valid comparison target. Configure PUBLIC_SERVER_IP, PUBLIC_SERVER_IPV6, or PLATFORM_CNAME_TARGET.";
  } else if (unexpectedA || unexpectedAaaa) {
    state = "DNS_MISMATCH";
    message = "DNS includes an address that differs from the configured platform target. Check all A and AAAA records and the configured target; a proxy can intentionally return different addresses.";
  } else if (aaaaRecords.length > 0 && !expectedAaaa && pointsToServer) {
    state = "CHECK_ERROR";
    message = "IPv4 or CNAME matches, but the domain also has an IPv6 address and PUBLIC_SERVER_IPV6 is not configured. Verify the IPv6 destination before treating the domain as healthy.";
  } else if (pointsToServer) {
    state = "PASS";
    message = "DNS matches a configured platform target. This confirms DNS only; check HTTPS and the tenant's link separately.";
  } else {
    state = "DNS_MISMATCH";
    message = "DNS resolves but does not match the configured platform target. Check the expected and actual records; a DNS proxy can intentionally return different addresses.";
  }

  return { domain: host, state, expectedA, expectedAaaa, expectedCname, aRecords, aaaaRecords, cnameRecords, resolves, pointsToServer, recommendedRecord, message, checkedAt };
}

export async function checkDomainDns(host: string): Promise<DomainDnsStatus> {
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(Object.assign(new Error("DNS lookup timed out"), { code: "ETIMEOUT" })), 8000);
  });
  const withDeadline = (query: Promise<string[]>) => Promise.race([query, deadline]);
  const [aResult, aaaaResult, cnameResult] = await Promise.allSettled([
    withDeadline(resolver.resolve4(host)),
    withDeadline(resolver.resolve6(host)),
    withDeadline(resolver.resolveCname(host)),
  ]);
  if (timeout) clearTimeout(timeout);
  resolver.cancel();
  return evaluateDomainDns({
    host,
    expectedA: configuredIp(process.env.PUBLIC_SERVER_IP, 4),
    expectedAaaa: configuredIp(process.env.PUBLIC_SERVER_IPV6, 6),
    expectedCname: configuredCname(),
    aResult,
    aaaaResult,
    cnameResult,
    checkedAt: new Date().toISOString(),
  });
}
