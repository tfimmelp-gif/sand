"use client";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type Alert = { id: string; hostString: string; toState: string; createdAt: string; acknowledgedAt: string | null };
export function DomainAlerts() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState("");
  async function refresh() { const response = await fetch("/api/admin/domain-alerts", { cache: "no-store" }); if (response.ok) setAlerts(await response.json()); else setError("Unable to load domain alerts."); }
  useEffect(() => { void refresh(); }, []);
  async function acknowledge(id: string) { const response = await fetch("/api/admin/domain-alerts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); if (response.ok) await refresh(); else setError("Unable to acknowledge alert."); }
  return <Card><CardHeader><CardTitle>Domain health alerts</CardTitle></CardHeader><CardContent><p className="mb-3 text-sm text-slate-500">DNS changes are recorded here after a domain changes between passing and failing. These are in-app alerts.</p>{error ? <p role="alert">{error}</p> : null}{alerts.length ? <div className="grid gap-2">{alerts.map((alert) => <div key={alert.id} className="dashboard-row flex flex-wrap items-center justify-between gap-3 p-3"><div><p className="break-all font-semibold">{alert.hostString} · {alert.toState === "PASS" ? "DNS recovered" : "DNS needs attention"}</p><p className="text-xs text-slate-500">{new Date(alert.createdAt).toLocaleString()} {alert.acknowledgedAt ? "· Acknowledged" : "· New"}</p></div>{!alert.acknowledgedAt ? <Button type="button" onClick={() => void acknowledge(alert.id)}>Acknowledge</Button> : null}</div>)}</div> : <p className="text-sm text-slate-500">No domain health changes recorded yet.</p>}</CardContent></Card>;
}
