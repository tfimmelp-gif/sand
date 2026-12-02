import assert from "node:assert/strict";
import { evaluateDomainDns } from "../src/lib/domain-dns";

const ok = (...value: string[]): PromiseFulfilledResult<string[]> => ({ status: "fulfilled", value });
const missing = (code = "ENODATA"): PromiseRejectedResult => ({ status: "rejected", reason: Object.assign(new Error(code), { code }) });
const base = {
  host: "tenant.example.com",
  expectedA: "104.207.89.75",
  expectedAaaa: null,
  expectedCname: "platform.example.com",
  aResult: ok("104.207.89.75"),
  aaaaResult: missing(),
  cnameResult: missing(),
  checkedAt: "2026-01-01T00:00:00.000Z",
};

assert.equal(evaluateDomainDns(base).state, "PASS");
assert.equal(evaluateDomainDns({ ...base, aResult: missing("ENOTFOUND"), aaaaResult: missing("ENOTFOUND"), cnameResult: missing("ENOTFOUND") }).state, "NOT_RESOLVED");
assert.equal(evaluateDomainDns({ ...base, aResult: missing("ETIMEOUT"), aaaaResult: missing(), cnameResult: missing() }).state, "CHECK_ERROR");
assert.equal(evaluateDomainDns({ ...base, aaaaResult: missing("ESERVFAIL") }).state, "CHECK_ERROR");
assert.equal(evaluateDomainDns({ ...base, aResult: ok("198.51.100.1") }).state, "DNS_MISMATCH");
assert.equal(evaluateDomainDns({ ...base, aResult: ok("104.207.89.75", "198.51.100.1") }).state, "DNS_MISMATCH");
assert.equal(evaluateDomainDns({ ...base, aResult: ok("104.21.29.212", "172.67.171.218"), aaaaResult: ok("2606:4700:3034::6815:1dd4", "2606:4700:3036::ac43:abda") }).state, "PROXY_DETECTED");
assert.equal(evaluateDomainDns({ ...base, aResult: ok("104.21.29.212", "198.51.100.1") }).state, "DNS_MISMATCH");
assert.equal(evaluateDomainDns({ ...base, expectedA: null, expectedCname: null }).state, "CONFIGURATION_MISSING");
assert.equal(evaluateDomainDns({ ...base, expectedA: null, aResult: missing(), cnameResult: ok("PLATFORM.EXAMPLE.COM.") }).state, "PASS");
assert.equal(evaluateDomainDns({ ...base, aaaaResult: ok("2001:db8::1") }).state, "CHECK_ERROR");
assert.equal(evaluateDomainDns({ ...base, expectedAaaa: "2001:db8::1", aaaaResult: ok("2001:0db8:0:0:0:0:0:1") }).state, "PASS");
console.log("DNS classification checks passed.");
