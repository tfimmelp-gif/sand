"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type SecurityEvent = { id: string; event: string; target?: string | null; createdAt: string; actor: string };
const labels: Record<string, string> = { LOGIN_SUCCESS: "Admin sign-in", LOGIN_FAILED: "Failed admin sign-in", AUTHENTICATOR_ENABLED: "Authenticator enabled", AUTHENTICATOR_DISABLED: "Authenticator disabled", RECOVERY_CODE_USED: "Recovery code used", RECOVERY_CODES_REPLACED: "Recovery codes replaced", SESSION_REVOKED: "Admin session revoked", TENANT_CREATED: "Tenant created", TENANT_UPDATED: "Tenant settings updated", TENANT_PASSWORD_RESET: "Tenant password reset", DOMAIN_ADDED: "Domain added", DOMAIN_DELETED: "Domain deleted", DOMAIN_ASSIGNED: "Domain assignment updated", DOMAIN_UNASSIGNED: "Domain assignment removed" };

export function AdminSecurityEvents() {
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => { void fetch("/api/admin/security-events", { cache: "no-store" }).then(async (response) => { if (!response.ok) throw new Error(); setEvents(await response.json()); }).catch(() => setError(true)); }, []);
  return <Card><CardHeader><CardTitle>Recent security activity</CardTitle></CardHeader><CardContent><p className="mb-4 text-sm text-slate-500">Recent admin sign-ins and account changes. Events are recorded after this feature is installed.</p>{error ? <p role="alert">Unable to load security activity.</p> : events.length ? <div className="divide-y divide-slate-200">{events.map((event) => <div key={event.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{labels[event.event] ?? event.event}{event.target ? ` · ${event.target}` : ""}<span className="block text-xs text-slate-500">{event.actor}</span></span><time className="text-slate-500" dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString()}</time></div>)}</div> : <p className="text-sm text-slate-500">No security events yet.</p>}</CardContent></Card>;
}
