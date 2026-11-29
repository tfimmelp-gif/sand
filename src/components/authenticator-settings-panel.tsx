"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

type AuthenticatorState = {
  enabled: boolean;
  secret: string | null;
  otpauthUrl: string | null;
};

const emptyState: AuthenticatorState = {
  enabled: false,
  secret: null,
  otpauthUrl: null,
};

export function AuthenticatorSettingsPanel() {
  const [state, setState] = useState<AuthenticatorState>(emptyState);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  async function loadSettings() {
    const response = await fetch("/api/user/settings/authenticator", { cache: "no-store" });
    if (response.ok) {
      setState((await response.json()) as AuthenticatorState);
    }
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  async function startSetup() {
    setIsSaving(true);
    setMessage("");
    const response = await fetch("/api/user/settings/authenticator", { method: "POST" });
    if (response.ok) {
      setState((await response.json()) as AuthenticatorState);
      setMessage("Add this secret to Google Authenticator, Microsoft Authenticator, Authy, or 1Password, then enter the 6-digit code.");
    } else {
      setMessage("Unable to start authenticator setup.");
    }
    setIsSaving(false);
  }

  async function enable() {
    setIsSaving(true);
    setMessage("");
    const response = await fetch("/api/user/settings/authenticator", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (response.ok) {
      setCode("");
      const result = await response.json() as AuthenticatorState & { recoveryCodes?: string[] };
      setState(result);
      setRecoveryCodes(result.recoveryCodes ?? []);
      setMessage("Authenticator login code enabled.");
    } else {
      const payload = await response.json().catch(() => ({ error: "Unable to enable authenticator." }));
      setMessage(payload.error ?? "Unable to enable authenticator.");
    }
    setIsSaving(false);
  }

  async function disable() {
    setIsSaving(true);
    setMessage("");
    const response = await fetch("/api/user/settings/authenticator", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, password }),
    });
    if (response.ok) {
      setCode("");
      setRecoveryCodes([]);
      setPassword("");
      setState((await response.json()) as AuthenticatorState);
      setMessage("Authenticator login code disabled.");
    } else {
      const payload = await response.json().catch(() => ({ error: "Unable to disable authenticator." }));
      setMessage(payload.error ?? "Unable to disable authenticator.");
    }
    setIsSaving(false);
  }

  async function replaceRecoveryCodes() {
    if (!window.confirm("Replace all existing recovery codes? Previously saved codes will stop working.")) return;
    setIsSaving(true); setMessage("");
    try {
      const response = await fetch("/api/user/settings/authenticator", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, password }) });
      const result = await response.json();
      if (!response.ok) { setMessage(result.error ?? "Unable to replace recovery codes."); return; }
      setRecoveryCodes(result.recoveryCodes ?? []); setCode(""); setPassword(""); setMessage("Recovery codes replaced.");
    } catch { setMessage("Unable to replace recovery codes."); } finally { setIsSaving(false); }
  }

  return (
    <div className="dashboard-subpanel p-4 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase text-indigo-300">Authenticator Login Code</p>
          <p className="mt-1 text-sm text-slate-500">Optional 6-digit TOTP verification for this account.</p>
        </div>
        <span
          className={
            state.enabled
              ? "rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700"
              : "rounded-full bg-slate-50 px-3 py-1 text-xs font-bold text-slate-700"
          }
        >
          {state.enabled ? "Enabled" : "Optional"}
        </span>
      </div>

      {state.secret && !state.enabled ? (
        <div className="mt-3 rounded-md border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
          <p className="font-bold">Manual secret</p>
          <p className="mt-1 break-all font-mono text-xs">{state.secret}</p>
          {state.otpauthUrl ? <p className="mt-2 break-all text-xs">{state.otpauthUrl}</p> : null}
        </div>
      ) : null}

      {recoveryCodes.length > 0 ? <div className="mt-3 rounded-md border border-amber-400/40 bg-amber-500/10 p-3" role="status"><p className="font-bold">Save these one-time recovery codes</p><p className="mt-1 text-sm">Each code can be used once. They will not be shown again after leaving this page.</p><div className="mt-3 grid gap-1 font-mono text-sm sm:grid-cols-2">{recoveryCodes.map((recoveryCode) => <span key={recoveryCode}>{recoveryCode}</span>)}</div><button type="button" className="mt-3 text-sm underline" onClick={() => setRecoveryCodes([])}>I have saved these codes</button></div> : null}

      {state.enabled ? <label className="mt-3 block text-sm">Current password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm" /></label> : null}
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm outline-none focus:border-indigo-400"
          placeholder="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
        />
        {state.secret && !state.enabled ? (
          <Button type="button" className="h-9 bg-indigo-600 px-3 hover:bg-indigo-500" disabled={isSaving} onClick={() => void enable()}>
            Verify
          </Button>
        ) : !state.enabled ? (
          <Button type="button" className="h-9 bg-indigo-600 px-3 hover:bg-indigo-500" disabled={isSaving} onClick={() => void startSetup()}>
            Set Up
          </Button>
        ) : null}
        {state.enabled ? (
          <Button type="button" className="h-9 bg-slate-700 px-3 hover:bg-slate-600" disabled={isSaving} onClick={() => void disable()}>
            Disable
          </Button>
        ) : null}
      </div>
      {state.enabled ? <Button type="button" className="mt-3 bg-slate-700 hover:bg-slate-600" disabled={isSaving || !password || code.length !== 6} onClick={() => void replaceRecoveryCodes()}>Generate replacement recovery codes</Button> : null}
      {message ? <p className="mt-2 text-xs font-semibold text-slate-500">{message}</p> : null}
    </div>
  );
}
