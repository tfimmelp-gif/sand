"use client";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type SessionItem = { id: string; current: boolean; createdAt: string; lastSeenAt: string; expiresAt: string };
export function AdminSessions() {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  async function refresh() { const response = await fetch("/api/admin/sessions", { cache: "no-store" }); if (response.ok) setSessions(await response.json()); else setMessage("Unable to load sessions."); }
  useEffect(() => { void refresh(); }, []);
  async function revoke(sessionId?: string) {
    setMessage("");
    const response = await fetch("/api/admin/sessions", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, allOthers: !sessionId, password, code }) });
    const result = await response.json();
    if (!response.ok) { setMessage(result.error ?? "Unable to revoke session."); return; }
    setPassword(""); setCode(""); setMessage(`${result.revoked} session(s) revoked.`);
    await refresh();
  }
  return <Card><CardHeader><CardTitle>Admin sessions</CardTitle></CardHeader><CardContent><p className="mb-4 text-sm text-slate-500">Admin sessions expire after 12 hours. Reauthenticate to revoke sessions.</p><div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Current password<input className="mt-1 h-10 w-full rounded border px-3" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label><label className="text-sm">Authenticator code, if enabled<input className="mt-1 h-10 w-full rounded border px-3" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} /></label></div><div className="mt-4 grid gap-2">{sessions.map((item) => <div className="dashboard-row flex flex-wrap items-center justify-between gap-2 p-3" key={item.id}><div><p className="text-sm font-semibold">{item.current ? "This session" : "Admin session"}</p><p className="text-xs text-slate-500">Started {new Date(item.createdAt).toLocaleString()} · Last active {new Date(item.lastSeenAt).toLocaleString()}</p></div>{!item.current ? <Button type="button" disabled={!password} onClick={() => void revoke(item.id)}>Revoke</Button> : null}</div>)}</div><Button className="mt-3" type="button" disabled={!password || sessions.every((item) => item.current)} onClick={() => void revoke()}>Sign out other sessions</Button>{message ? <p role="status" className="mt-3 text-sm">{message}</p> : null}</CardContent></Card>;
}
