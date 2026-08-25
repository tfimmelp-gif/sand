import { isIP } from "node:net";
import { resolve4, resolve6, resolveCname } from "node:dns/promises";

import { normalizeHost } from "@/lib/domains";

export type DomainDnsState =
  | "PASS"
  | "DNS_MISMATCH"
  | "NOT_RESOLVED"
  | "CONFIGURATION_MISSING"
  | "CHECK_ERROR";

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

function unique(values: string[]) {
  return [...new Set(values)];
}

function configuredIp(value: string | undefined, version: 4 | 6) {
  const candidate = value?.trim() ?? "";
  if (!candidate || isIP(candidate) !== version) return null;

  // RFC documentation ranges should never be accepted as deployed targets.
  if (version === 4 && (/^192\.0\.2\./.test(candidate) || /^198\.51\.100\./.test(candidate) || /^203\.0\.113\./.test(candidate))) {
    return null;
  }

  return candidate;
}

function configuredCname() {
  const candidate = normalizeHost(process.env.PLATFORM_CNAME_TARGET ?? process.env.NEXT_PUBLIC_APP_DOMAIN ?? "").replace(/\.$/, "");
  return candidate && candidate !== "yourplatform.com" ? candidate : null;
}

export async function checkDomainDns(host: string): Promise<DomainDnsStatus> {
  const expectedA = configuredIp(process.env.PUBLIC_SERVER_IP, 4);
  const expectedAaaa = configuredIp(process.env.PUBLIC_SERVER_IPV6, 6);
  const expectedCname = configuredCname();
  const recommendedRecord = host.split(".").length > 2 ? "CNAME or A/AAAA" : "A or AAAA";
  const checkedAt = new Date().toISOString();

  try {
    const [aResult, aaaaResult, cnameResult] = await Promise.allSettled([
      resolve4(host),
      resolve6(host),
      resolveCname(host),
    ]);
    const aRecords = aResult.status === "fulfilled" ? unique(aResult.value) : [];
    const aaaaRecords = aaaaResult.status === "fulfilled" ? unique(aaaaResult.value) : [];
    const cnameRecords = cnameResult.status === "fulfilled"
      ? unique(cnameResult.value.map((value) => normalizeHost(value).replace(/\.$/, "")))
      : [];
    const resolves = aRecords.length > 0 || aaaaRecords.length > 0 || cnameRecords.length > 0;

    if (!expectedA && !expectedAaaa && !expectedCname) {
      return {
        domain: host,
        state: "CONFIGURATION_MISSING",
        expectedA,
        expectedAaaa,
        expectedCname,
        aRecords,
        aaaaRecords,
        cnameRecords,
        resolves,
        pointsToServer: false,
        recommendedRecord,
        message: "Configure PUBLIC_SERVER_IP, PUBLIC_SERVER_IPV6, or PLATFORM_CNAME_TARGET before evaluating DNS.",
        checkedAt,
      };
    }

    const pointsToServer = Boolean(
      (expectedA && aRecords.includes(expectedA)) ||
      (expectedAaaa && aaaaRecords.includes(expectedAaaa)) ||
      (expectedCname && cnameRecords.includes(expectedCname)),
    );
    const state: DomainDnsState = pointsToServer ? "PASS" : resolves ? "DNS_MISMATCH" : "NOT_RESOLVED";
    const message = pointsToServer
      ? "DNS points to this platform."
      : resolves
        ? "DNS resolves, but not to a configured platform target."
        : "DNS does not resolve yet.";

    return {
      domain: host,
      state,
      expectedA,
      expectedAaaa,
      expectedCname,
      aRecords,
      aaaaRecords,
      cnameRecords,
      resolves,
      pointsToServer,
      recommendedRecord,
      message,
      checkedAt,
    };
  } catch {
    return {
      domain: host,
      state: "CHECK_ERROR",
      expectedA,
      expectedAaaa,
      expectedCname,
      aRecords: [],
      aaaaRecords: [],
      cnameRecords: [],
      resolves: false,
      pointsToServer: false,
      recommendedRecord,
      message: "The DNS lookup could not be completed.",
      checkedAt,
    };
  }
}