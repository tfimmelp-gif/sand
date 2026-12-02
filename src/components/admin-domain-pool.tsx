"use client";

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminIcon } from "@/components/admin-icon";
import type { DomainDnsState, DomainDnsStatus } from "@/lib/domain-dns";

export type AdminGlobalDomain = {
  id: string;
  hostString: string;
  status: string;
  isGlobal: boolean;
  createdAt: string;
  _count?: { links: number };
  assignedUsers?: Array<{ id: string; email: string; expiresAt?: string | null }>;
  dnsCheck?: { result: DomainDnsStatus } | null;
};

type Filter = "ALL" | "OPEN" | "ASSIGNED" | "IN_USE" | "PASS" | "FAILING" | "UNCHECKED";
type Sort = "NEWEST" | "HOST" | "LINKS" | "DNS";

const stateLabels: Record<DomainDnsState, string> = {
  PASS: "DNS matches",
  PROXY_DETECTED: "Cloudflare proxy",
  DNS_MISMATCH: "Target mismatch",
  NOT_RESOLVED: "No DNS records",
  CONFIGURATION_MISSING: "Setup required",
  CHECK_ERROR: "Check incomplete",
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
  const [expanded, setExpanded] = useState(true);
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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tlsStatuses, setTlsStatuses] = useState<Record<string, { status: string; message: string; validTo?: string }>>({});
  const [tlsCheckingIds, setTlsCheckingIds] = useState<string[]>([]);

  async function checkTls(domain: AdminGlobalDomain) {
    setTlsCheckingIds((current) => [...current, domain.id]);
    try { const response = await fetch(`/api/admin/domains/tls-status?id=${encodeURIComponent(domain.id)}`, { cache: "no-store" }); const result = await response.json(); setTlsStatuses((current) => ({ ...current, [domain.id]: response.ok ? result : { status: "error", message: result.error ?? "Unable to check HTTPS." } })); } catch { setTlsStatuses((current) => ({ ...current, [domain.id]: { status: "error", message: "Unable to check HTTPS." } })); } finally { setTlsCheckingIds((current) => current.filter((id) => id !== domain.id)); }
  }

  useEffect(() => {
    setDnsStatuses((current) => {
      const next = { ...current };
      for (const domain of domains) {
        const saved = domain.dnsCheck?.result;
        if (saved && (!next[domain.id] || new Date(saved.checkedAt).getTime() > new Date(next[domain.id].checkedAt).getTime())) next[domain.id] = saved;
      }
      return next;
    });
  }, [domains]);

  const currentStatuses = domains.map((domain) => dnsStatuses[domain.id]).filter(Boolean);
  const passingCount = currentStatuses.filter((result) => result.state === "PASS").length;
  const failingCount = domains.filter((domain) => domain.status !== "ACTIVE" || (dnsStatuses[domain.id] && dnsStatuses[domain.id].state !== "PASS") || tlsStatuses[domain.id]?.status === "error").length;
  const assignedCount = domains.filter((domain) => (domain.assignedUsers?.length ?? 0) > 0).length;
  const expiringAssignments = domains.reduce((total, domain) => total + (domain.assignedUsers ?? []).filter((user) => user.expiresAt && new Date(user.expiresAt).getTime() <= Date.now() + 7 * 86_400_000).length, 0);

  function exportInventory() {
    const cell = (value: string | number) => { const text = String(value).replace(/^[\t\r\n ]*[=+@-]/, "'$&"); return `"${text.replace(/"/g, '""')}"`; };
    const lines = [["Domain", "Status", "DNS", "Last checked", "Links", "Assignments expiring in 7 days"], ...visibleDomains.map((domain) => [domain.hostString, domain.status, dnsStatuses[domain.id]?.state ?? "UNCHECKED", dnsStatuses[domain.id]?.checkedAt ?? "", domain._count?.links ?? 0, (domain.assignedUsers ?? []).filter((user) => user.expiresAt && new Date(user.expiresAt).getTime() <= Date.now() + 7 * 86_400_000).length])];
    const blob = new Blob([lines.map((line) => line.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "domain-inventory.csv"; link.click(); URL.revokeObjectURL(url);
  }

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
      if (filter === "FAILING") return domain.status !== "ACTIVE" || Boolean(state && state !== "PASS") || tlsStatuses[domain.id]?.status === "error";
      if (filter === "UNCHECKED") return !state;
      return true;
    });

    return next.sort((left, right) => {
      if (sort === "HOST") return left.hostString.localeCompare(right.hostString);
      if (sort === "LINKS") return (right._count?.links ?? 0) - (left._count?.links ?? 0);
      if (sort === "DNS") return (dnsStatuses[left.id]?.state ?? "ZZZ").localeCompare(dnsStatuses[right.id]?.state ?? "ZZZ");
      return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    });
  }, [dnsStatuses, domains, filter, search, sort, tlsStatuses]);

  async function addDomain(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setIsAdding(true);
    try {
      const response = await fetch("/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostString: host, status: "ACTIVE" }),
      });
      if (!response.ok) { setMessage(await responseError(response, "Unable to add global domain.")); return; }
      setHost("");
      try { await onDomainsChanged(); setMessage("Domain added. Run a DNS check to verify its records."); }
      catch { setMessage("Domain added, but the list could not be refreshed. Reload the page to see it."); }
    } catch {
      setMessage("Could not contact the server. Refresh the list before retrying; the domain may have been added.");
    } finally { setIsAdding(false); }
  }

  async function checkDomain(domain: AdminGlobalDomain) {
    setCheckingIds((current) => [...current, domain.id]);
    try {
      const response = await fetch(`/api/admin/domains/dns-status?id=${encodeURIComponent(domain.id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await responseError(response, "Unable to check DNS."));
      const result = (await response.json()) as DomainDnsStatus;
      setDnsStatuses((current) => ({ ...current, [domain.id]: result }));
      if (result.state === "PASS" || result.state === "PROXY_DETECTED") await checkTls(domain);
      else setTlsStatuses((current) => { const next = { ...current }; delete next[domain.id]; return next; });
    } catch (error) {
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
          message: error instanceof Error ? error.message : "Unable to check DNS. Check your connection and try again.",
          checkedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setCheckingIds((current) => current.filter((id) => id !== domain.id));
    }
  }

  async function checkDomains(targets: AdminGlobalDomain[]) {
    if (targets.length === 0 || checkProgress) return;
    let cursor = 0;
    let completed = 0;
    setCheckProgress({ done: 0, total: targets.length });

    async function worker() {
      while (cursor < targets.length) {
        const domain = targets[cursor++];
        await checkDomain(domain);
        completed += 1;
        setCheckProgress({ done: completed, total: targets.length });
      }
    }

    try { await Promise.all(Array.from({ length: Math.min(3, targets.length) }, () => worker())); }
    finally { setCheckProgress(null); }
  }

  async function deleteDomain(domain: AdminGlobalDomain) {
    const confirmed = window.confirm(
      `Delete ${domain.hostString}? It will immediately stop being authorized for new TLS certificates.`,
    );
    if (!confirmed) return;
    setDeletingId(domain.id);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/domains/${domain.id}`, { method: "DELETE" });
      if (!response.ok) { setMessage(await responseError(response, "Unable to delete domain.")); return; }
      setSelectedIds((current) => current.filter((id) => id !== domain.id));
      setDnsStatuses((current) => {
        const next = { ...current };
        delete next[domain.id];
        return next;
      });
      try { await onDomainsChanged(); setMessage(`${domain.hostString} deleted.`); }
      catch { setMessage(`${domain.hostString} deleted, but the list could not refresh. Reload the page.`); }
    } catch {
      setMessage("Could not contact the server. Refresh the list before retrying; the domain may have been deleted.");
    } finally { setDeletingId(""); }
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
          <div className="admin-list-heading"><div><p className="admin-section-kicker">ADD TO YOUR POOL</p><h3>Register a domain</h3><p>Add a platform-owned domain to make it available for assignments.</p></div><span className="admin-title-icon"><AdminIcon name="plus" /></span></div>
          <form onSubmit={addDomain} className="dashboard-subpanel admin-workflow grid gap-4 p-4 md:grid-cols-[1fr_auto] md:items-end">
            <label className="text-sm font-medium text-slate-700">
              Platform-Owned Domain
              <input value={host} onChange={(event) => setHost(event.target.value)} placeholder="go.yourplatform.com" className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900" required />
            </label>
            <Button type="submit" disabled={isAdding}>{isAdding ? "Adding..." : "Add Global Domain"}</Button>
          </form>
          {message ? <p className="mt-4 text-sm font-medium text-slate-600" role="status">{message}</p> : null}

          <div className="admin-list-heading mt-6"><div><p className="admin-section-kicker">DOMAIN HEALTH</p><h3>Pool at a glance</h3><p>Saved DNS results are refreshed by the worker and manual checks.</p></div></div>
          <div className="admin-domain-stats mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Total", domains.length, "Registered domains"],
              ["Checked", currentStatuses.length, `${domains.length - currentStatuses.length} unchecked`],
              ["Passing", passingCount, "Pointing to platform"],
              ["Attention", failingCount, "Domain, DNS, or HTTPS needs review"],
              ["Expiring", expiringAssignments, "Assignments expired or due within 7 days"],
            ].map(([label, value, detail]) => (
              <div key={String(label)} className="dashboard-subpanel p-3 shadow-none">
                <p className="text-xs font-bold uppercase text-cyan-300">{label}</p>
                <p className="mt-1 text-2xl font-black text-slate-950">{value}</p>
                <p className="text-xs text-slate-500">{detail}</p>
              </div>
            ))}
          </div>

          <div className="admin-list-heading mt-6"><div><p className="admin-section-kicker">MANAGE DOMAINS</p><h3>Domain inventory</h3><p>Search, filter, and inspect domain assignments and DNS.</p></div><div className="flex items-center gap-2"><span className="admin-count">{visibleDomains.length} shown</span><Button type="button" onClick={exportInventory}>Export CSV</Button></div></div>
          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto_auto_auto_auto]">
            <input aria-label="Search domains" value={search} onChange={(event) => setSearch(event.target.value.toLowerCase())} placeholder="Search domains..." className="h-10 rounded-md border border-slate-300 px-3 text-sm outline-none focus:border-slate-900" />
            <select aria-label="Filter domains" value={filter} onChange={(event) => setFilter(event.target.value as Filter)} className="h-10 rounded-md border border-slate-300 px-3 text-sm">
              <option value="ALL">All domains</option><option value="OPEN">Open</option><option value="ASSIGNED">Assigned</option><option value="IN_USE">With links</option><option value="PASS">DNS matches</option><option value="FAILING">Needs attention</option><option value="UNCHECKED">Unchecked</option>
            </select>
            <select aria-label="Sort domains" value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="h-10 rounded-md border border-slate-300 px-3 text-sm">
              <option value="NEWEST">Newest</option><option value="HOST">Hostname</option><option value="LINKS">Most links</option><option value="DNS">DNS state</option>
            </select>
            <Button type="button" className="bg-slate-600 hover:bg-slate-500" disabled={Boolean(checkProgress) || selectedIds.length === 0} onClick={() => void checkDomains(domains.filter((domain) => selectedIds.includes(domain.id)))}>Check selected ({selectedIds.length})</Button>
            <Button type="button" className="bg-cyan-600 hover:bg-cyan-500" disabled={Boolean(checkProgress) || domains.length === 0} onClick={() => void checkDomains(domains)}>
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
              const tlsResult = tlsStatuses[domain.id];
              const healthLabel = domain.status !== "ACTIVE" ? `Domain ${domain.status.toLowerCase()}` : tlsResult?.status === "error" ? "HTTPS check failed" : result?.state === "PASS" && tlsResult?.status !== "valid" ? "DNS matches; HTTPS not verified" : result ? stateLabels[result.state] : "DNS unchecked";
              const healthy = domain.status === "ACTIVE" && result?.state === "PASS" && tlsResult?.status === "valid";
              const proxied = domain.status === "ACTIVE" && result?.state === "PROXY_DETECTED" && tlsResult?.status !== "error";
              const attention = domain.status !== "ACTIVE" || (result && result.state !== "PASS" && result.state !== "PROXY_DETECTED") || tlsResult?.status === "error";
              return (
                <article key={domain.id} className="dashboard-row p-3">
                  <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr_auto] xl:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-950"><input type="checkbox" aria-label={`Select ${domain.hostString}`} className="mr-2" checked={selectedIds.includes(domain.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, domain.id] : current.filter((id) => id !== domain.id))} /><span className={healthy ? "mr-2 text-emerald-600" : proxied ? "mr-2 text-sky-500" : attention ? "mr-2 text-rose-600" : "mr-2 text-slate-500"} title={healthLabel} aria-label={healthLabel}>{healthy ? "● ✓" : proxied ? "● ≈" : attention ? "● !" : "● ?"}</span>{domain.hostString}</p>
                      <p className="text-sm text-slate-500">{linkCount} links · {assignmentLabel(domain)} · Added {new Date(domain.createdAt).toLocaleDateString()}</p>
                      {result ? <p className="text-xs text-slate-500">Last DNS check: {new Date(result.checkedAt).toLocaleString()}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-semibold">
                      <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-700">{domain.status}</span>
                      <span className={`rounded-full px-3 py-1 ${result?.state === "PASS" ? "bg-emerald-50 text-emerald-700" : result?.state === "PROXY_DETECTED" ? "bg-blue-50 text-blue-700" : result ? "bg-amber-50 text-amber-700" : "bg-slate-50 text-slate-600"}`}>
                        {result ? stateLabels[result.state] : "Unchecked"}
                      </span>
                      {tlsResult?.status === "error" ? <span className="rounded-full bg-red-50 px-3 py-1 text-red-700">HTTPS failed</span> : null}
                    </div>
                    <div className="flex flex-wrap gap-2 xl:justify-end">
                      <Button type="button" className="h-8 bg-cyan-600 px-3 hover:bg-cyan-500" disabled={checkingIds.includes(domain.id)} onClick={() => void checkDomain(domain)}>{checkingIds.includes(domain.id) ? "Checking" : "Check DNS"}</Button>
                      <Button type="button" className="h-8 bg-slate-600 px-3" disabled={tlsCheckingIds.includes(domain.id) || checkingIds.includes(domain.id)} onClick={() => void checkTls(domain)}>{tlsCheckingIds.includes(domain.id) ? "Checking HTTPS" : "Check HTTPS"}</Button>
                      {result ? <Button type="button" className="h-8 bg-slate-600 px-3 hover:bg-slate-500" onClick={() => setDetailsId(detailsId === domain.id ? "" : domain.id)}>{detailsId === domain.id ? "Hide DNS" : "DNS Details"}</Button> : null}
                      <Button type="button" title={blocked ? `Remove ${linkCount ? `${linkCount} links` : ""}${linkCount && assignmentCount ? " and " : ""}${assignmentCount ? `${assignmentCount} assignments` : ""} first` : `Delete ${domain.hostString}`} className="h-8 bg-red-600 px-3 hover:bg-red-500" disabled={blocked || deletingId === domain.id} onClick={() => void deleteDomain(domain)}>{deletingId === domain.id ? "Deleting" : "Delete"}</Button>
                    </div>
                  </div>
                  {domain.status !== "ACTIVE" ? <p className="mt-2 text-xs text-amber-600">Domain status is {domain.status}; public links require an active domain.</p> : null}
                  {result ? <p role="status" className="mt-2 text-xs text-slate-500">DNS: {result.message}</p> : null}
                  {tlsStatuses[domain.id] ? <p role="status" className="mt-2 text-xs text-slate-500">HTTPS: {tlsStatuses[domain.id].message}{tlsStatuses[domain.id].validTo ? ` Expires ${new Date(tlsStatuses[domain.id].validTo!).toLocaleDateString()}.` : ""}</p> : null}
                  {result && detailsId === domain.id ? (
                    <div className="dashboard-subpanel mt-3 grid gap-3 p-3 text-xs shadow-none md:grid-cols-2">
                      <div><p className="font-bold text-slate-800">Result</p><p className="mt-1 text-slate-600">{result.message}</p><p className="mt-1 text-slate-500">Recommended: {result.recommendedRecord}</p>{([['A', result.expectedA], ['AAAA', result.expectedAaaa], ['CNAME', result.expectedCname]] as const).filter(([, value]) => value).map(([type, value]) => <div className="mt-2 flex flex-wrap items-center gap-2" key={type}><span className="font-mono">{type}: {value}</span><button type="button" className="rounded border px-2 py-1" onClick={() => { if (!navigator.clipboard) { setMessage("Copy unavailable. Select and copy the target manually."); return; } void navigator.clipboard.writeText(value ?? "").then(() => setMessage(`${type} target copied.`)).catch(() => setMessage("Copy failed. Select and copy the target manually.")); }}>Copy {type}</button></div>)}</div>
                      <div className="min-w-0 space-y-1 font-mono text-slate-600">
                        <p className="break-all">Expected A: {result.expectedA ?? "not configured"}</p><p className="break-all">Expected AAAA: {result.expectedAaaa ?? "not configured"}</p><p className="break-all">Expected CNAME: {result.expectedCname ?? "not configured"}</p>
                        <p className="break-all">Actual A: {result.aRecords.join(", ") || "none"}</p><p className="break-all">Actual AAAA: {result.aaaaRecords.join(", ") || "none"}</p><p className="break-all">Actual CNAME: {result.cnameRecords.join(", ") || "none"}</p>
                      </div>
                    </div>
                  ) : null}
                  {(domain.assignedUsers?.length ?? 0) > 0 ? <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold text-slate-500">Assigned tenants ({domain.assignedUsers?.length})</summary><ul className="mt-2 space-y-1">{domain.assignedUsers?.map((user) => <li key={user.id} className="break-all text-xs text-slate-500">{user.email} · {user.expiresAt ? `Expires ${new Date(user.expiresAt).toLocaleDateString()}` : "No expiry"}</li>)}</ul></details> : null}
                </article>
              );
            })}
          </div>
        </CardContent>
      ) : null}
    </Card>
  );
}
