"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DomainDnsState, DomainDnsStatus } from "@/lib/domain-dns";

export type AdminGlobalDomain = {
  id: string;
  hostString: string;
  status: string;
  isGlobal: boolean;
  createdAt: string;
  _count?: { links: number };
  assignedUsers?: Array<{ id: string; email: string }>;
};

type Filter = "ALL" | "OPEN" | "ASSIGNED" | "IN_USE" | "PASS" | "FAILING" | "UNCHECKED";
type Sort = "NEWEST" | "HOST" | "LINKS" | "DNS";

const stateLabels: Record<DomainDnsState, string> = {
  PASS: "Passing",
  DNS_MISMATCH: "Target mismatch",
  NOT_RESOLVED: "Not resolved",
  CONFIGURATION_MISSING: "Setup required",
  CHECK_ERROR: "Check error",
};

function assignmentLabel(domain: AdminGlobalDomain) {
  const count = domain.assignedUsers?.length ?? 0;
  if (count === 0) return "Unassigned";
  if (count === 1) return `Assigned to ${domain.assignedUsers?.[0].email}`;
  return `Reused by ${count} tenants`;
}

async function responseError(response: Response, fallback: string) {
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  return payload.error ?? `${fallback} (${response.status})`;
}

export function AdminDomainPool({
  domains,
  onDomainsChanged,
}: {
  domains: AdminGlobalDomain[];
  onDomainsChanged: () => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [host, setHost] = useState("");
  const [message, setMessage] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [sort, setSort] = useState<Sort>("NEWEST");
  const [dnsStatuses, setDnsStatuses] = useState<Record<string, DomainDnsStatus>>({});
  const [checkingIds, setCheckingIds] = useState<string[]>([]);
  const [checkProgress, setCheckProgress] = useState<{ done: number; total: number } | null>(null);
  const [deletingId, setDeletingId] = useState("");
  const [detailsId, setDetailsId] = useState("");

  const passingCount = Object.values(dnsStatuses).filter((result) => result.state === "PASS").length;
  const failingCount = Object.values(dnsStatuses).filter((result) =>
    result.state === "DNS_MISMATCH" || result.state === "NOT_RESOLVED" || result.state === "CHECK_ERROR",
  ).length;
  const assignedCount = domains.filter((domain) => (domain.assignedUsers?.length ?? 0) > 0).length;

  const visibleDomains = useMemo(() => {
    const query = search.trim().toLowerCase();
    const next = domains.filter((domain) => {
      if (query && !domain.hostString.includes(query)) return false;
      const assignments = domain.assignedUsers?.length ?? 0;
      const links = domain._count?.links ?? 0;
      const state = dnsStatuses[domain.id]?.state;
      if (filter === "OPEN") return assignments === 0 && links === 0;
      if (filter === "ASSIGNED") return assignments > 0;
      if (filter === "IN_USE") return links > 0;
      if (filter === "PASS") return state === "PASS";
      if (filter === "FAILING") return state === "DNS_MISMATCH" || state === "NOT_RESOLVED" || state === "CHECK_ERROR";
      if (filter === "UNCHECKED") return !state;
      return true;
    });

    return next.sort((left, right) => {
      if (sort === "HOST") return left.hostString.localeCompare(right.hostString);
      if (sort === "LINKS") return (right._count?.links ?? 0) - (left._count?.links ?? 0);
      if (sort === "DNS") return (dnsStatuses[left.id]?.state ?? "ZZZ").localeCompare(dnsStatuses[right.id]?.state ?? "ZZZ");
      return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    });
  }, [dnsStatuses, domains, filter, search, sort]);

  async function addDomain(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setIsAdding(true);
    const response = await fetch("/api/admin/domains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostString: host, status: "ACTIVE" }),
    });
    if (response.ok) {
      setHost("");
      setMessage("Global domain added.");
      await onDomainsChanged();
    } else {
      setMessage(await responseError(response, "Unable to add global domain."));
    }
    setIsAdding(false);
  }

  async function checkDomain(domain: AdminGlobalDomain) {
    setCheckingIds((current) => [...current, domain.id]);
    const response = await fetch(`/api/admin/domains/dns-status?id=${encodeURIComponent(domain.id)}`, { cache: "no-store" });
    if (response.ok) {
      const result = (await response.json()) as DomainDnsStatus;
      setDnsStatuses((current) => ({ ...current, [domain.id]: result }));
    } else {
      const error = await responseError(response, "Unable to check DNS.");
      setDnsStatuses((current) => ({
        ...current,
        [domain.id]: {
          domain: domain.hostString,
          state: "CHECK_ERROR",
          expectedA: null,
          expectedAaaa: null,
          expectedCname: null,
          aRecords: [],
          aaaaRecords: [],
          cnameRecords: [],
          resolves: false,
          pointsToServer: false,
          recommendedRecord: "A, AAAA, or CNAME",
          message: error,
          checkedAt: new Date().toISOString(),
        },
      }));
    }
    setCheckingIds((current) => current.filter((id) => id !== domain.id));
  }

  async function checkAll() {
    if (domains.length === 0 || checkProgress) return;
    let cursor = 0;
    let completed = 0;
    setCheckProgress({ done: 0, total: domains.length });

    async function worker() {
      while (cursor < domains.length) {
        const domain = domains[cursor++];
        await checkDomain(domain);
        completed += 1;
        setCheckProgress({ done: completed, total: domains.length });
      }
    }

    await Promise.all(Array.from({ length: Math.min(3, domains.length) }, () => worker()));
    setCheckProgress(null);
  }

  async function deleteDomain(domain: AdminGlobalDomain) {
    const confirmed = window.confirm(
      `Delete ${domain.hostString}? It will immediately stop being authorized for new TLS certificates.`,
    );
    if (!confirmed) return;
    setDeletingId(domain.id);
    setMessage("");
    const response = await fetch(`/api/admin/domains/${domain.id}`, { method: "DELETE" });
    if (response.ok) {
      setDnsStatuses((current) => {
        const next = { ...current };
        delete next[domain.id];
        return next;
      });
      setMessage(`${domain.hostString} deleted.`);
      await onDomainsChanged();
    } else {
      setMessage(await responseError(response, "Unable to delete domain."));
    }
    setDeletingId("");
  }

  return (
    <Card id="domain-pool">
      <CardHeader className="bg-cyan-500/10">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-4 text-left"
          aria-expanded={expanded}
          aria-controls="domain-pool-content"
          onClick={() => setExpanded((current) => !current)}
        >
          <span className="flex items-center gap-3">
            <span className="dashboard-icon h-8 w-8 text-cyan-300">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 0 20" /><path d="M12 2a15.3 15.3 0 0 0 0 20" />
              </svg>
            </span>
            <span>
              <CardTitle>Domain Pool</CardTitle>
              <span className="mt-0.5 block text-xs font-medium text-slate-500">
                {domains.length} total · {assignedCount} assigned · {failingCount} need attention
              </span>
            </span>
          </span>
          <span className={`text-xl text-slate-500 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true">⌄</span>
        </button>
      </CardHeader>

      {expanded ? (
        <CardContent id="domain-pool-content">
          <form onSubmit={addDomain} className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
            <label className="text-sm font-medium text-slate-700">
              Platform-Owned Domain
              <input value={host} onChange={(event) => setHost(event.target.value)} placeholder="go.yourplatform.com" className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900" required />
            </label>
            <Button type="submit" disabled={isAdding}>{isAdding ? "Adding..." : "Add Global Domain"}</Button>
          </form>
          {message ? <p className="mt-4 text-sm font-medium text-slate-600" role="status">{message}</p> : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Total", domains.length, "Registered domains"],
              ["Checked", Object.keys(dnsStatuses).length, `${domains.length - Object.keys(dnsStatuses).length} unchecked`],
              ["Passing", passingCount, "Pointing to platform"],
              ["Failing", failingCount, "DNS attention needed"],
            ].map(([label, value, detail]) => (
              <div key={String(label)} className="dashboard-subpanel p-3 shadow-none">
                <p className="text-xs font-bold uppercase text-cyan-300">{label}</p>
                <p className="mt-1 text-2xl font-black text-slate-950">{value}</p>
                <p className="text-xs text-slate-500">{detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto_auto_auto]">
            <input aria-label="Search domains" value={search} onChange={(event) => setSearch(event.target.value.toLowerCase())} placeholder="Search domains..." className="h-10 rounded-md border border-slate-300 px-3 text-sm outline-none focus:border-slate-900" />
            <select aria-label="Filter domains" value={filter} onChange={(event) => setFilter(event.target.value as Filter)} className="h-10 rounded-md border border-slate-300 px-3 text-sm">
              <option value="ALL">All domains</option><option value="OPEN">Open</option><option value="ASSIGNED">Assigned</option><option value="IN_USE">With links</option><option value="PASS">Passing</option><option value="FAILING">Failing</option><option value="UNCHECKED">Unchecked</option>
            </select>
            <select aria-label="Sort domains" value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="h-10 rounded-md border border-slate-300 px-3 text-sm">
              <option value="NEWEST">Newest</option><option value="HOST">Hostname</option><option value="LINKS">Most links</option><option value="DNS">DNS state</option>
            </select>
            <Button type="button" className="bg-cyan-600 hover:bg-cyan-500" disabled={Boolean(checkProgress) || domains.length === 0} onClick={() => void checkAll()}>
              {checkProgress ? `Checking ${checkProgress.done}/${checkProgress.total}` : "Check All"}
            </Button>
          </div>

          <div className="mt-5 grid gap-3">
            {domains.length === 0 ? <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No global domains have been added yet.</p> : null}
            {domains.length > 0 && visibleDomains.length === 0 ? <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No domains match the current search and filters.</p> : null}
            {visibleDomains.map((domain) => {
              const result = dnsStatuses[domain.id];
              const linkCount = domain._count?.links ?? 0;
              const assignmentCount = domain.assignedUsers?.length ?? 0;
              const blocked = linkCount > 0 || assignmentCount > 0;
              return (
                <article key={domain.id} className="dashboard-row p-3">
                  <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr_auto] xl:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-950">{domain.hostString}</p>
                      <p className="text-sm text-slate-500">{linkCount} links · {assignmentLabel(domain)} · Added {new Date(domain.createdAt).toLocaleDateString()}</p>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-semibold">
                      <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-700">{domain.status}</span>
                      <span className={`rounded-full px-3 py-1 ${result?.state === "PASS" ? "bg-emerald-50 text-emerald-700" : result ? "bg-amber-50 text-amber-700" : "bg-slate-50 text-slate-600"}`}>
                        {result ? stateLabels[result.state] : "Unchecked"}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 xl:justify-end">
                      <Button type="button" className="h-8 bg-cyan-600 px-3 hover:bg-cyan-500" disabled={checkingIds.includes(domain.id)} onClick={() => void checkDomain(domain)}>{checkingIds.includes(domain.id) ? "Checking" : "Check DNS"}</Button>
                      {result ? <Button type="button" className="h-8 bg-slate-600 px-3 hover:bg-slate-500" onClick={() => setDetailsId(detailsId === domain.id ? "" : domain.id)}>{detailsId === domain.id ? "Hide DNS" : "DNS Details"}</Button> : null}
                      <Button type="button" title={blocked ? `Remove ${linkCount ? `${linkCount} links` : ""}${linkCount && assignmentCount ? " and " : ""}${assignmentCount ? `${assignmentCount} assignments` : ""} first` : `Delete ${domain.hostString}`} className="h-8 bg-red-600 px-3 hover:bg-red-500" disabled={blocked || deletingId === domain.id} onClick={() => void deleteDomain(domain)}>{deletingId === domain.id ? "Deleting" : "Delete"}</Button>
                    </div>
                  </div>
                  {result && detailsId === domain.id ? (
                    <div className="dashboard-subpanel mt-3 grid gap-3 p-3 text-xs shadow-none md:grid-cols-2">
                      <div><p className="font-bold text-slate-800">Result</p><p className="mt-1 text-slate-600">{result.message}</p><p className="mt-1 text-slate-500">Recommended: {result.recommendedRecord}</p></div>
                      <div className="min-w-0 space-y-1 font-mono text-slate-600">
                        <p className="break-all">Expected A: {result.expectedA ?? "not configured"}</p><p className="break-all">Expected AAAA: {result.expectedAaaa ?? "not configured"}</p><p className="break-all">Expected CNAME: {result.expectedCname ?? "not configured"}</p>
                        <p className="break-all">Actual A: {result.aRecords.join(", ") || "none"}</p><p className="break-all">Actual AAAA: {result.aaaaRecords.join(", ") || "none"}</p><p className="break-all">Actual CNAME: {result.cnameRecords.join(", ") || "none"}</p>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </CardContent>
      ) : null}
    </Card>
  );
}