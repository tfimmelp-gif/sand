"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AdminIcon } from "@/components/admin-icon";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";

const sections = [
  { href: "/dashboard", label: "Overview", icon: "overview" },
  { href: "/dashboard/links", label: "Link Builder", icon: "links" },
  { href: "/dashboard/pages", label: "Assigned Pages", icon: "presets" },
  { href: "/dashboard/workspace-domains", label: "Domains & Rotation", icon: "domains" },
  { href: "/dashboard/submissions", label: "Submissions", icon: "submissions" },
  { href: "/dashboard/activity", label: "Activity", icon: "activity" },
  { href: "/dashboard/settings", label: "Settings & Security", icon: "security" },
] as const;

export function TenantSidebar() {
  const pathname = usePathname();
  const [email, setEmail] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/session", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json())
      .then((session) => setEmail(session?.user?.email ?? ""))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return <aside className="app-sidebar"><div className="app-brand"><p className="app-brand-kicker">Tenant Portal</p><div className="tenant-identity"><span className="tenant-identity-indicator" aria-hidden="true" /><h1 className="app-brand-title tenant-identity-name" title={email || "Workspace"}>{email || "Workspace"}</h1></div><p className="tenant-identity-caption">Workspace active</p></div><nav className="app-sidebar-nav" aria-label="Tenant navigation">{sections.map(({ href, label, icon }) => {
    const current = href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
    return <a key={href} href={href} aria-current={current ? "page" : undefined} className={`admin-nav-link tenant-nav-${icon}`}><span className="tenant-nav-icon"><AdminIcon name={icon} /></span><span>{label}</span>{current ? <span className="admin-nav-current" /> : null}</a>;
  })}</nav><div className="app-sidebar-actions"><ThemeToggle /><SignOutButton /></div></aside>;
}
