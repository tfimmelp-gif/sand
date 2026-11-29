"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { AdminIcon } from "@/components/admin-icon";
import { AdminSecurityEvents } from "@/components/admin-security-events";
import { AdminSessions } from "@/components/admin-sessions";
import { DomainAlerts } from "@/components/domain-alerts";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { AuthenticatorSettingsPanel } from "@/components/authenticator-settings-panel";
import { AdminDomainPool, type AdminGlobalDomain } from "@/components/admin-domain-pool";
import { formatExpiry } from "@/lib/expiration";

type AdminUser = {
  id: string;
  email: string;
  role: string;
  assignedDomainId?: string | null;
  assignedDomainExpiresAt?: string | null;
  domainAssignments: Array<{ domainId: string; expiresAt: string | null; domain: { id: string; hostString: string; status: string } }>;
  tenantAccessActive: boolean;
  tenantAccessExpiresAt?: string | null;
  autoRotationEnabled: boolean;
  autoRotationMode: "SHORT" | "LONG";
  autoRotationIntervalHours?: number | null;
  nextAutoRotationAt?: string | null;
  lastAutoRotationAt?: string | null;
  assignedDomain?: {
    id: string;
    hostString: string;
    status: string;
  } | null;
  createdAt: string;
  _count?: {
    links: number;
    domains: number;
  };
};

type GlobalDomain = AdminGlobalDomain;

type ManagedLink = {
  id: string;
  slug: string;
  destinationUrl: string;
  indexPagePreset: string;
  redirectSource: "ADMIN_DESTINATION" | "PRESET_CONTROLLED";
  expiresAt?: string | null;
  status: string;
  user?: {
    id: string;
    email: string;
  };
  domain?: {
    id: string;
    hostString: string;
    status: string;
  };
  _count?: {
    clicks: number;
  };
  slugAliases?: Array<{
    id: string;
    slug: string;
    expiresAt: string;
  }>;
};

type PagePreset = {
  key: string;
  name: string;
  description: string;
  folderPath: string;
  htmlContent: string;
  files: Array<{
    id?: string;
    filePath: string;
    contentType: string;
    content: string;
    contentEncoding?: string;
  }>;
};

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function normalizePagePreset(preset: PagePreset): PagePreset {
  return {
    ...preset,
    files: asArray(preset.files),
  };
}

const noStoreFetch: RequestInit = { cache: "no-store" };

export default function SuperAdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [globalDomains, setGlobalDomains] = useState<GlobalDomain[]>([]);
  const [managedLinks, setManagedLinks] = useState<ManagedLink[]>([]);
  const [pagePresets, setPagePresets] = useState<PagePreset[]>([]);
  const [editingPresetKey, setEditingPresetKey] = useState("minimal");
  const [editingPreset, setEditingPreset] = useState<PagePreset | null>(null);
  const [editingFilePath, setEditingFilePath] = useState("index.html");
  const [presetZipFile, setPresetZipFile] = useState<File | null>(null);
  const [isUploadingPresetZip, setIsUploadingPresetZip] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [linkTenantId, setLinkTenantId] = useState("");
  const [linkDomainId, setLinkDomainId] = useState("");
  const [linkPagePreset, setLinkPagePreset] = useState("minimal");
  const [linkRedirectSource, setLinkRedirectSource] = useState<"ADMIN_DESTINATION" | "PRESET_CONTROLLED">("ADMIN_DESTINATION");
  const [linkExpiryBundle, setLinkExpiryBundle] = useState("none");
  const [linkSlug, setLinkSlug] = useState("");
  const [linkDestination, setLinkDestination] = useState("");
  const [message, setMessage] = useState("");
  const [linkMessage, setLinkMessage] = useState("");
  const [presetMessage, setPresetMessage] = useState("");
  const [assigningDomainUserId, setAssigningDomainUserId] = useState("");
  const [savingLinkPresetId, setSavingLinkPresetId] = useState("");
  const [savingLinkRedirectId, setSavingLinkRedirectId] = useState("");
  const [savingTenantAccessUserId, setSavingTenantAccessUserId] = useState("");
  const [tenantAccessBundles, setTenantAccessBundles] = useState<Record<string, string>>({});
  const [tenantResetPasswords, setTenantResetPasswords] = useState<Record<string, string>>({});
  const [adminResetPasswords, setAdminResetPasswords] = useState<Record<string, string>>({});
  const [adminResetCodes, setAdminResetCodes] = useState<Record<string, string>>({});
  const [tenantResetMessages, setTenantResetMessages] = useState<Record<string, { type: "success" | "error"; text: string }>>({});
  const [tenantResetReveal, setTenantResetReveal] = useState<Record<string, boolean>>({});
  const [tenantResetClearAuthenticator, setTenantResetClearAuthenticator] = useState<Record<string, boolean>>({});
  const [resettingTenantPasswordUserId, setResettingTenantPasswordUserId] = useState("");
  const [rotationPolicies, setRotationPolicies] = useState<
    Record<string, { enabled: boolean; mode: "SHORT" | "LONG"; intervalHours: string }>
  >({});
  const [domainExpiryBundles, setDomainExpiryBundles] = useState<Record<string, string>>({});
  const [domainChoices, setDomainChoices] = useState<Record<string, string>>({});
  const [linkExpiryBundles, setLinkExpiryBundles] = useState<Record<string, string>>({});
  const [linkEdits, setLinkEdits] = useState<Record<string, { destinationUrl: string; slug: string }>>({});
  const [savingLinkExpiryId, setSavingLinkExpiryId] = useState("");
  const [savingManagedLinkId, setSavingManagedLinkId] = useState("");
  const [deletingManagedLinkId, setDeletingManagedLinkId] = useState("");
  const [clearingAliasesLinkId, setClearingAliasesLinkId] = useState("");
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [tenantSearch, setTenantSearch] = useState("");
  const [newPresetName, setNewPresetName] = useState("");
  const [newPresetKey, setNewPresetKey] = useState("");
  const [newPresetDescription, setNewPresetDescription] = useState("");
  const pathname = usePathname();
  const view = pathname === "/admin" || pathname === "/admin/users" ? "overview" : pathname.split("/")[2];
  const activeGlobalDomains = useMemo(() => globalDomains.filter((domain) => domain.status === "ACTIVE"), [globalDomains]);
  const selectedTenant = useMemo(() => users.find((user) => user.id === linkTenantId), [linkTenantId, users]);
  const selectedTenantAssignedDomain = useMemo(
    () =>
      selectedTenant?.domainAssignments?.some((assignment) => assignment.domainId === linkDomainId && (!assignment.expiresAt || new Date(assignment.expiresAt).getTime() > Date.now()))
        ? activeGlobalDomains.find((domain) => domain.id === linkDomainId)
        : null,
    [activeGlobalDomains, selectedTenant, linkDomainId],
  );

  function domainAssignmentLabel(domain: GlobalDomain) {
    const assignedUsers = domain.assignedUsers ?? [];
    if (assignedUsers.length === 0) return "Unassigned";
    if (assignedUsers.length === 1) return `Assigned to ${assignedUsers[0].email}`;
    return `Reused by ${assignedUsers.length} tenants`;
  }

  async function fetchUsers() {
    const response = await fetch("/api/admin/users", noStoreFetch);
    if (response.ok) {
      setUsers(asArray<AdminUser>(await response.json()));
    }
  }

  async function fetchGlobalDomains() {
    const response = await fetch("/api/admin/domains", noStoreFetch);
    if (response.ok) {
      setGlobalDomains(asArray<GlobalDomain>(await response.json()));
    }
  }

  async function fetchManagedLinks() {
    const response = await fetch("/api/admin/links", noStoreFetch);
    if (response.ok) {
      setManagedLinks(asArray<ManagedLink>(await response.json()));
    }
  }

  async function fetchPagePresets() {
    const response = await fetch("/api/admin/page-presets", noStoreFetch);
    if (response.ok) {
      const presets = asArray<PagePreset>(await response.json()).map(normalizePagePreset);
      setPagePresets(presets);
      const activePreset = presets.find((preset) => preset.key === editingPresetKey) ?? presets[0] ?? null;
      setEditingPreset(activePreset ? { ...activePreset } : null);
      if (activePreset) {
        setEditingPresetKey(activePreset.key);
      }
    }
  }

  async function refreshAdminData() {
    await Promise.all([fetchUsers(), fetchGlobalDomains(), fetchManagedLinks(), fetchPagePresets()]);
  }

  async function refreshAdminLiveData() {
    await Promise.all([fetchUsers(), fetchGlobalDomains(), fetchManagedLinks()]);
  }

  async function handleProvisionUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (response.ok) {
      setEmail("");
      setPassword("");
      setMessage("Tenant workspace provisioned.");
      await fetchUsers();
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Provisioning failed." }));
    setMessage(payload.error ?? "Provisioning failed.");
  }

  async function handleCreateManagedLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLinkMessage("");

    const response = await fetch("/api/admin/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: linkTenantId,
        domainId: linkDomainId,
        slug: linkSlug,
        destinationUrl: linkDestination,
        indexPagePreset: linkPagePreset,
        redirectSource: linkRedirectSource,
        expiryBundle: linkExpiryBundle,
      }),
    });

    if (response.ok) {
      setLinkSlug("");
      setLinkDestination("");
      setLinkRedirectSource("ADMIN_DESTINATION");
      setLinkExpiryBundle("none");
      setLinkMessage("Tenant link created and assigned.");
      await Promise.all([fetchManagedLinks(), fetchUsers()]);
      return;
    }

    const responseText = await response.text();
    try {
      const payload = JSON.parse(responseText) as { error?: string };
      setLinkMessage(payload.error ?? `Unable to create tenant link. (${response.status})`);
    } catch {
      setLinkMessage(responseText ? `Unable to create tenant link. (${response.status}) ${responseText.slice(0, 180)}` : `Unable to create tenant link. (${response.status})`);
    }
  }

  async function handleLinkExpiryChange(linkId: string) {
    setSavingLinkExpiryId(linkId);
    setLinkMessage("");

    const response = await fetch(`/api/admin/links/${linkId}/expiry`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiryBundle: linkExpiryBundles[linkId] ?? "none" }),
    });

    if (response.ok) {
      const updatedLink = (await response.json()) as ManagedLink;
      setManagedLinks((currentLinks) => currentLinks.map((link) => (link.id === updatedLink.id ? updatedLink : link)));
      setLinkMessage("URL expiry updated.");
      setSavingLinkExpiryId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to update URL expiry." }));
    setLinkMessage(payload.error ?? "Unable to update URL expiry.");
    setSavingLinkExpiryId("");
  }

  async function handleManagedLinkPresetChange(linkId: string, indexPagePreset: string) {
    setSavingLinkPresetId(linkId);
    setLinkMessage("");

    const response = await fetch(`/api/admin/links/${linkId}/page-preset`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ indexPagePreset }),
    });

    if (response.ok) {
      const updatedLink = (await response.json()) as ManagedLink;
      setManagedLinks((currentLinks) =>
        currentLinks.map((link) => (link.id === updatedLink.id ? updatedLink : link)),
      );
      setLinkMessage("Link page preset updated. Refresh the public link to see the selected homepage.");
      setSavingLinkPresetId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to update link preset." }));
    setLinkMessage(payload.error ?? "Unable to update link preset.");
    setSavingLinkPresetId("");
  }

  async function handleManagedLinkRedirectSourceChange(
    linkId: string,
    redirectSource: "ADMIN_DESTINATION" | "PRESET_CONTROLLED",
  ) {
    setSavingLinkRedirectId(linkId);
    setLinkMessage("");

    const response = await fetch(`/api/admin/links/${linkId}/redirect-source`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ redirectSource }),
    });

    if (response.ok) {
      const updatedLink = (await response.json()) as ManagedLink;
      setManagedLinks((currentLinks) => currentLinks.map((link) => (link.id === updatedLink.id ? updatedLink : link)));
      setLinkMessage("Redirect source updated.");
      setSavingLinkRedirectId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to update redirect source." }));
    setLinkMessage(payload.error ?? "Unable to update redirect source.");
    setSavingLinkRedirectId("");
  }

  async function handleManagedLinkSave(link: ManagedLink) {
    const edit = linkEdits[link.id] ?? { slug: link.slug, destinationUrl: link.destinationUrl };
    setSavingManagedLinkId(link.id);
    setLinkMessage("");

    const response = await fetch(`/api/admin/links/${link.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: edit.slug,
        destinationUrl: edit.destinationUrl,
      }),
    });

    if (response.ok) {
      const updatedLink = (await response.json()) as ManagedLink;
      setManagedLinks((currentLinks) => currentLinks.map((currentLink) => (currentLink.id === updatedLink.id ? updatedLink : currentLink)));
      setLinkEdits((current) => {
        const next = { ...current };
        delete next[link.id];
        return next;
      });
      setLinkMessage("Tenant link updated.");
      setSavingManagedLinkId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to update tenant link." }));
    setLinkMessage(payload.error ?? "Unable to update tenant link.");
    setSavingManagedLinkId("");
  }

  async function handleManagedLinkDelete(link: ManagedLink) {
    const confirmed = window.confirm(`Delete ${link.domain?.hostString ?? "domain"}/${link.slug}? This removes the tenant link and its old prefixes.`);

    if (!confirmed) {
      return;
    }

    setDeletingManagedLinkId(link.id);
    setLinkMessage("");

    const response = await fetch(`/api/admin/links/${link.id}`, {
      method: "DELETE",
    });

    if (response.ok) {
      setManagedLinks((currentLinks) => currentLinks.filter((currentLink) => currentLink.id !== link.id));
      setLinkMessage("Tenant link deleted.");
      setDeletingManagedLinkId("");
      await Promise.all([fetchManagedLinks(), fetchUsers()]);
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to delete tenant link." }));
    setLinkMessage(payload.error ?? "Unable to delete tenant link.");
    setDeletingManagedLinkId("");
  }

  async function handleClearLinkAliases(link: ManagedLink) {
    if ((link.slugAliases ?? []).length === 0) {
      setLinkMessage("This URL has no old prefixes to clear.");
      return;
    }

    setClearingAliasesLinkId(link.id);
    setLinkMessage("");

    const response = await fetch(`/api/admin/links/${link.id}/aliases`, {
      method: "DELETE",
    });

    if (response.ok) {
      setLinkMessage("Old prefixes cleared from the tenant portal.");
      await fetchManagedLinks();
      setClearingAliasesLinkId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to clear old prefixes." }));
    setLinkMessage(payload.error ?? "Unable to clear old prefixes.");
    setClearingAliasesLinkId("");
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/session", { cache: "no-store" }).then((response) => response.json()).then((session) => {
      if (!active) return;
      if (session?.user?.role !== "SUPER_ADMIN") { window.location.assign("/admin/login"); return; }
      setIsAuthorized(true);
      setIsCheckingAuth(false);
    }).catch(() => { if (active) window.location.assign("/admin/login"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isAuthorized) {
      return;
    }

    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        void refreshAdminLiveData();
      }
    }

    void refreshAdminData();
    const intervalId = window.setInterval(refreshWhenVisible, 10_000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [isAuthorized]);

  useEffect(() => {
    const activePreset = pagePresets.find((preset) => preset.key === editingPresetKey) ?? null;
    setEditingPreset(activePreset ? { ...activePreset } : null);
    setEditingFilePath("index.html");
  }, [editingPresetKey, pagePresets]);

  useEffect(() => {
    const tenantUsers = users.filter((user) => user.role === "WORKSPACE_USER");

    if (!linkTenantId && tenantUsers.length > 0) {
      setLinkTenantId(tenantUsers[0].id);
    }

    if (selectedTenantAssignedDomain && linkDomainId !== selectedTenantAssignedDomain.id) {
      setLinkDomainId(selectedTenantAssignedDomain.id);
      return;
    }

    if (!selectedTenantAssignedDomain) {
      const first = selectedTenant?.domainAssignments?.find((assignment) => activeGlobalDomains.some((domain) => domain.id === assignment.domainId) && (!assignment.expiresAt || new Date(assignment.expiresAt).getTime() > Date.now()));
      if (first && first.domainId !== linkDomainId) setLinkDomainId(first.domainId);
    }

    if (!linkPagePreset && pagePresets.length > 0) {
      setLinkPagePreset(pagePresets[0].key);
    }
  }, [activeGlobalDomains, globalDomains, linkDomainId, linkPagePreset, linkTenantId, pagePresets, selectedTenantAssignedDomain, users]);

  async function handleSavePreset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPresetMessage("");

    if (!editingPreset) {
      setPresetMessage("Choose a preset first.");
      return;
    }

    const response = await fetch("/api/admin/page-presets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editingPreset),
    });

    if (response.ok) {
      setPresetMessage("index.html preset saved.");
      await fetchPagePresets();
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to save preset." }));
    setPresetMessage(payload.error ?? "Unable to save preset.");
  }

  async function handleCreatePreset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = await fetch("/api/admin/page-presets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: newPresetKey, name: newPresetName, description: newPresetDescription }) });
    const result = await response.json();
    if (!response.ok) { setPresetMessage(result.error || "Unable to create preset."); return; }
    setNewPresetName(""); setNewPresetKey(""); setNewPresetDescription("");
    await fetchPagePresets(); setEditingPresetKey(result.key); setPresetMessage("Preset created. You can edit it below.");
  }

  async function handleUploadPresetZip() {
    setPresetMessage("");

    if (!editingPreset || !presetZipFile) {
      setPresetMessage("Choose a preset and upload a .zip package.");
      return;
    }

    setIsUploadingPresetZip(true);
    const formData = new FormData();
    formData.set("key", editingPreset.key);
    formData.set("name", editingPreset.name);
    formData.set("description", editingPreset.description);
    formData.set("archive", presetZipFile);

    const response = await fetch("/api/admin/page-presets", {
      method: "POST",
      body: formData,
    });

    if (response.ok) {
      const preset = normalizePagePreset(await response.json());
      setEditingPreset(preset);
      setEditingFilePath("index.html");
      setPresetZipFile(null);
      setPresetMessage("Preset ZIP uploaded. index.html, dashboard.html, and assets are now served together.");
      await fetchPagePresets();
      setIsUploadingPresetZip(false);
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to upload preset ZIP." }));
    setPresetMessage(payload.error ?? "Unable to upload preset ZIP.");
    setIsUploadingPresetZip(false);
  }

  async function handleAssignTenantDomain(userId: string, assignedDomainId: string, remove = false) {
    setAssigningDomainUserId(userId);
    setMessage("");

    const response = await fetch("/api/admin/tenant-domains", {
      method: remove ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        domainId: assignedDomainId,
        expiryBundle: domainExpiryBundles[`${userId}:${assignedDomainId}`] ?? domainExpiryBundles[userId] ?? "none",
      }),
    });

    if (response.ok) {
      setMessage("Tenant domain assignment updated.");
      await fetchUsers();
      setAssigningDomainUserId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to assign domain." }));
    setMessage(payload.error ?? "Unable to assign domain.");
    setAssigningDomainUserId("");
  }

  async function handleTenantAccessBundle(userId: string, tenantAccessActive = true) {
    setSavingTenantAccessUserId(userId);
    setMessage("");

    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        tenantAccessActive,
        tenantAccessBundle: tenantAccessActive ? tenantAccessBundles[userId] ?? "1m" : "none",
      }),
    });

    if (response.ok) {
      setMessage(tenantAccessActive ? "Tenant access bundle approved." : "Tenant access deactivated.");
      await fetchUsers();
      setSavingTenantAccessUserId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to update tenant access." }));
    setMessage(payload.error ?? "Unable to update tenant access.");
    setSavingTenantAccessUserId("");
  }

  async function handleTenantPasswordReset(user: AdminUser) {
    const newPassword = tenantResetPasswords[user.id]?.trim() ?? "";
    setMessage("");
    setTenantResetMessages((current) => {
      const next = { ...current };
      delete next[user.id];
      return next;
    });

    if (user.role !== "WORKSPACE_USER") {
      setTenantResetMessages((current) => ({
        ...current,
        [user.id]: { type: "error", text: "Only tenant workspace passwords can be reset here." },
      }));
      return;
    }

    if (newPassword.length < 8) {
      setTenantResetMessages((current) => ({
        ...current,
        [user.id]: { type: "error", text: "Enter a new tenant password with at least 8 characters." },
      }));
      return;
    }

    setResettingTenantPasswordUserId(user.id);

    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: user.id,
        newPassword,
        clearAuthenticator: Boolean(tenantResetClearAuthenticator[user.id]),
        adminPassword: adminResetPasswords[user.id] ?? "",
        adminCode: adminResetCodes[user.id] ?? "",
      }),
    });

    if (response.ok) {
      const payload = (await response.json().catch(() => ({
        authenticatorCleared: Boolean(tenantResetClearAuthenticator[user.id]),
      }))) as { authenticatorCleared?: boolean };
      setTenantResetPasswords((current) => {
        const next = { ...current };
        delete next[user.id];
        return next;
      });
      setTenantResetClearAuthenticator((current) => ({ ...current, [user.id]: false }));
      setAdminResetPasswords((current) => ({ ...current, [user.id]: "" }));
      setAdminResetCodes((current) => ({ ...current, [user.id]: "" }));
      setTenantResetMessages((current) => ({
        ...current,
        [user.id]: {
          type: "success",
          text: `Password reset saved for ${user.email}.${payload.authenticatorCleared ? " Authenticator was cleared." : ""}`,
        },
      }));
      setResettingTenantPasswordUserId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to reset tenant password." }));
    setTenantResetMessages((current) => ({
      ...current,
      [user.id]: { type: "error", text: payload.error ?? "Unable to reset tenant password." },
    }));
    setResettingTenantPasswordUserId("");
  }

  async function handleRotationPolicy(user: AdminUser) {
    setSavingTenantAccessUserId(user.id);
    setMessage("");
    const policy = rotationPolicies[user.id] ?? {
      enabled: user.autoRotationEnabled,
      mode: user.autoRotationMode ?? "SHORT",
      intervalHours: String(user.autoRotationIntervalHours ?? 24),
    };

    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: user.id,
        autoRotationEnabled: policy.enabled,
        autoRotationMode: policy.mode,
        autoRotationIntervalHours: Number(policy.intervalHours),
      }),
    });

    if (response.ok) {
      setMessage(policy.enabled ? "Auto-rotation policy saved." : "Auto-rotation disabled.");
      await fetchUsers();
      setSavingTenantAccessUserId("");
      return;
    }

    const payload = await response.json().catch(() => ({ error: "Unable to save auto-rotation policy." }));
    setMessage(payload.error ?? "Unable to save auto-rotation policy.");
    setSavingTenantAccessUserId("");
  }

  const selectedPresetFile =
    editingFilePath === "index.html"
      ? {
          filePath: "index.html",
          content: editingPreset?.htmlContent ?? "",
          contentEncoding: "utf8",
          contentType: "text/html; charset=utf-8",
        }
      : editingPreset?.files.find((file) => file.filePath === editingFilePath);
  const isSelectedPresetTextFile = !selectedPresetFile || (selectedPresetFile.contentEncoding ?? "utf8") === "utf8";
  const tenants = users.filter((user) => user.role === "WORKSPACE_USER");
  const currentTime = Date.now();
  const accessIssues = tenants.filter((user) => !user.tenantAccessActive || (user.tenantAccessExpiresAt && new Date(user.tenantAccessExpiresAt).getTime() <= currentTime));
  const assignmentIssues = tenants.filter((user) => !user.domainAssignments?.some((assignment) => assignment.domain.status === "ACTIVE" && (!assignment.expiresAt || new Date(assignment.expiresAt).getTime() > currentTime)));
  const inactiveDomains = globalDomains.filter((domain) => domain.status !== "ACTIVE");
  const recentTenants = [...tenants].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 4);
  const overviewMetrics = [
    { label: "Active tenants", value: tenants.length - accessIssues.length, detail: `${tenants.length} total workspaces`, icon: "◉", href: "/admin/tenants", tone: "sky" },
    { label: "Active domains", value: globalDomains.length - inactiveDomains.length, detail: `${globalDomains.length} domains in pool`, icon: "◎", href: "/admin/domains", tone: "mint" },
    { label: "Active links", value: managedLinks.filter((link) => link.status === "ACTIVE" && (!link.expiresAt || new Date(link.expiresAt).getTime() > currentTime)).length, detail: `${managedLinks.length} managed links`, icon: "↗", href: "/admin/links", tone: "violet" },
    { label: "Page presets", value: pagePresets.length, detail: "Available for your links", icon: "▤", href: "/admin/presets", tone: "amber" },
  ];
  const overviewIssues = [
    { label: "Tenant access", detail: "Inactive or expired workspace access", count: accessIssues.length, href: "/admin/tenants", icon: "◉" },
    { label: "Domain assignments", detail: "Missing or expired tenant domains", count: assignmentIssues.length, href: "/admin/tenants", icon: "◎" },
    { label: "Inactive domains", detail: "Domains that are not active in the pool", count: inactiveDomains.length, href: "/admin/domains", icon: "◇" },
  ];

  if (isCheckingAuth) {
    return (
      <main className="app-shell dark-shell flex min-h-screen items-center justify-center p-6">
        <div className="dashboard-card p-6 text-sm font-semibold">
          Checking super admin access...
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell dark-shell admin-console">
      <aside className="app-sidebar">
        <div className="app-brand">
          <p className="app-brand-kicker">Super Admin</p>
          <h1 className="app-brand-title">Control Center</h1>
        </div>
        <nav className="app-sidebar-nav">
        {([ ["overview", "/admin", "Overview"], ["tenants", "/admin/tenants", "Tenants"], ["links", "/admin/links", "Links"], ["domains", "/admin/domains", "Domains"], ["presets", "/admin/presets", "Presets"], ["security", "/admin/security", "Security"] ] as const).map(([key, href, label]) => <a key={key} href={href} aria-current={view === key ? "page" : undefined} className="admin-nav-link"><AdminIcon name={key} /><span>{label}</span>{view === key ? <span className="admin-nav-current" /> : null}</a>)}
        </nav>
        <div className="app-sidebar-actions">
          <ThemeToggle />
          <SignOutButton callbackUrl="/admin/login" />
        </div>
      </aside>

      <div className="app-main">
      <div className="mx-auto max-w-7xl space-y-5">
      {view !== "overview" ? <header className="admin-section-hero">
        <div><p className="overview-eyebrow"><span /> CONTROL CENTER / {view.toUpperCase()}</p><h1>{({ tenants: "Tenant workspaces", links: "Managed links", domains: "Domain pool", presets: "Page presets", security: "Admin security" } as Record<string, string>)[view] ?? "Control Center"}</h1><p>{({ tenants: "Provision accounts and manage access, domains, and workspace settings.", links: "Create and maintain the destinations and pages assigned to your tenants.", domains: "Manage your domain inventory and check DNS health in one place.", presets: "Create, preview, and edit the pages available for your links.", security: "Manage the sign-in protection for your administrator account." } as Record<string, string>)[view]}</p></div>
        <div className="admin-hero-icon"><AdminIcon name={(["tenants", "links", "domains", "presets", "security"] as const).find((key) => key === view) ?? "overview"} /></div>
      </header> : null}

      {view !== "overview" ? <nav className="admin-section-nav" aria-label="On this page">{(view === "tenants" ? [["#tenant-access", "Provision tenant"], ["#workspaces", "Workspaces"]] : view === "links" ? [["#create-managed-link", "Create link"], ["#link-inventory", "Link inventory"]] : view === "domains" ? [["#domain-pool", "Domain inventory"]] : view === "presets" ? [["#create-preset", "Create preset"], ["#preset-library", "Preset library"], ["#preset-editor", "Editor"]] : [["#security", "Authenticator"]]).map(([href, label]) => <a key={href} href={href}>{label}<span aria-hidden="true">↗</span></a>)}</nav> : null}

      {view === "overview" ? <div className="admin-overview">
        <header className="overview-hero">
          <div><p className="overview-eyebrow"><span /> CONTROL CENTER / OVERVIEW</p><h1>Everything in one place.</h1><p className="overview-hero-copy">A clear view of your workspaces, domains, and links.</p></div>
          <div className="overview-hero-actions"><a className="overview-action secondary" href="/admin/links#managed-links">Create link <span aria-hidden="true">↗</span></a><a className="overview-action primary" href="/admin/tenants#tenant-access"><span aria-hidden="true">＋</span> Add tenant</a></div>
        </header>
        <div className="overview-heading"><div><p className="overview-kicker">YOUR PLATFORM</p><h2>At a glance</h2></div><span>Live overview</span></div>
        <section aria-label="Platform summary" className="overview-metrics">{overviewMetrics.map((metric) => <a href={metric.href} key={metric.label} className={`overview-metric tone-${metric.tone}`}><div className="overview-metric-top"><span className="overview-metric-icon" aria-hidden="true">{metric.icon}</span><span className="overview-metric-arrow" aria-hidden="true">↗</span></div><p className="overview-metric-value">{metric.value}</p><h3>{metric.label}</h3><p className="overview-metric-detail">{metric.detail}</p></a>)}</section>
        <div className="overview-columns">
          <section className="overview-panel"><div className="overview-panel-heading"><div><p className="overview-kicker">STAY ON TOP</p><h2>Needs attention</h2><p>Items that may need your review.</p></div><span className="overview-total">{accessIssues.length + assignmentIssues.length + inactiveDomains.length} items</span></div><div className="overview-issue-list">{overviewIssues.map((issue) => <a href={issue.href} className="overview-issue" key={issue.label}><span className={issue.count ? "overview-issue-icon has-issues" : "overview-issue-icon"} aria-hidden="true">{issue.icon}</span><span className="overview-issue-copy"><strong>{issue.label}</strong><small>{issue.detail}</small></span><span className={issue.count ? "overview-count has-issues" : "overview-count"}>{issue.count}</span><span className="overview-row-arrow" aria-hidden="true">→</span></a>)}</div><p className="overview-note">Domain DNS health is checked in the Domains view.</p></section>
          <section className="overview-panel"><div className="overview-panel-heading"><div><p className="overview-kicker">YOUR WORKSPACES</p><h2>Recently added</h2><p>The latest tenants on your platform.</p></div><a className="overview-view-all" href="/admin/tenants">View all <span aria-hidden="true">→</span></a></div><div className="overview-workspaces">{recentTenants.length ? recentTenants.map((tenant) => <a href="/admin/tenants" key={tenant.id} className="overview-workspace"><span className="overview-avatar" aria-hidden="true">{tenant.email.charAt(0).toUpperCase()}</span><span className="overview-workspace-copy"><strong>{tenant.email}</strong><small>Added {new Date(tenant.createdAt).toLocaleDateString()}</small></span><span className={accessIssues.some((issue) => issue.id === tenant.id) ? "overview-status inactive" : "overview-status"}>{accessIssues.some((issue) => issue.id === tenant.id) ? "Inactive" : "Active"}</span></a>) : <div className="overview-empty"><span aria-hidden="true">＋</span><strong>Your first workspace starts here</strong><p>Provision a tenant to see it appear in this list.</p><a href="/admin/tenants#tenant-access">Add your first tenant →</a></div>}</div></section>
        </div>
      </div> : null}

      {view === "security" ? <><Card id="security">
        <CardHeader className="bg-indigo-500/10">
          <CardTitle className="flex items-center gap-3"><span className="admin-title-icon"><AdminIcon name="security" /></span><span>Authenticator settings<span className="admin-title-description">Protect this administrator account with a verification code.</span></span></CardTitle>
        </CardHeader>
        <CardContent>
          <AuthenticatorSettingsPanel />
        </CardContent>
      </Card><AdminSessions /><AdminSecurityEvents /></> : null}

      {view === "tenants" ? <Card id="tenant-access">
        <CardHeader className="bg-sky-500/10">
          <CardTitle className="flex items-center gap-3">
            <span className="dashboard-icon h-8 w-8 text-sky-300">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M19 8v6" />
                <path d="M22 11h-6" />
              </svg>
            </span>
            Provision New Tenant Workspace
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleProvisionUser} className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <label className="text-sm font-medium text-slate-700">
              Tenant Email Account
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900"
                required
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Initial Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900"
                minLength={8}
                required
              />
            </label>
            <Button type="submit">Issue Login Access</Button>
          </form>
          {message ? <p className="mt-4 text-sm font-medium text-slate-600">{message}</p> : null}
        </CardContent>
      </Card> : null}

      {view === "links" ? <Card id="managed-links">
        <CardHeader className="bg-violet-500/10">
          <CardTitle className="flex items-center gap-3">
            <span className="dashboard-icon h-8 w-8 text-violet-300">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            </span>
            Managed Tenant Links
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <form id="create-managed-link" onSubmit={handleCreateManagedLink} className="dashboard-subpanel admin-workflow p-4">
            <div className="admin-workflow-heading"><span className="admin-title-icon"><AdminIcon name="plus" /></span><div><h3>Create a managed link</h3><p>Choose a tenant, then configure its page and destination.</p></div></div>
            <div className="grid gap-4 lg:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Tenant
                <select
                  value={linkTenantId}
                  onChange={(event) => setLinkTenantId(event.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
                  required
                >
                  {users
                    .filter((user) => user.role === "WORKSPACE_USER")
                    .map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.email}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Locked Domain
                <select
                  value={linkDomainId}
                  onChange={(event) => setLinkDomainId(event.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
                  required
                >
                  {activeGlobalDomains.filter((domain) => selectedTenant?.domainAssignments?.some((assignment) => assignment.domainId === domain.id && (!assignment.expiresAt || new Date(assignment.expiresAt).getTime() > Date.now()))).map((domain) => (
                    <option key={domain.id} value={domain.id}>
                      {domain.hostString}
                    </option>
                  ))}
                </select>
                <span className={selectedTenantAssignedDomain ? "mt-1 block text-xs text-slate-500" : "mt-1 block text-xs text-amber-300"}>
                  {selectedTenantAssignedDomain
                    ? `Assigned domain: ${selectedTenantAssignedDomain.hostString}`
                    : "Assign an active domain to this tenant first."}
                </span>
              </label>
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_1fr]">
              <label className="text-sm font-medium text-slate-700">
                URL Prefix
                <input
                  value={linkSlug}
                  onChange={(event) => setLinkSlug(event.target.value)}
                  placeholder="welcome"
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900"
                  required
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Page Preset
                <select
                  value={linkPagePreset}
                  onChange={(event) => setLinkPagePreset(event.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
                  required
                >
                  {pagePresets.map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Redirect Source
                <select
                  value={linkRedirectSource}
                  onChange={(event) => setLinkRedirectSource(event.target.value as "ADMIN_DESTINATION" | "PRESET_CONTROLLED")}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
                >
                  <option value="ADMIN_DESTINATION">Admin URL</option>
                  <option value="PRESET_CONTROLLED">Preset redirect</option>
                </select>
              </label>
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_2fr_auto] lg:items-end">
              <label className="text-sm font-medium text-slate-700">
                URL Expiry
                <select
                  value={linkExpiryBundle}
                  onChange={(event) => setLinkExpiryBundle(event.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
                >
                  <option value="none">No expiry</option>
                  <option value="1w">1 week</option>
                  <option value="2w">2 weeks</option>
                  <option value="1m">1 month</option>
                  <option value="3m">3 months</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Admin Destination URL
                <input
                  type="url"
                  value={linkDestination}
                  onChange={(event) => setLinkDestination(event.target.value)}
                  placeholder={linkRedirectSource === "PRESET_CONTROLLED" ? "Optional for preset-controlled links" : "https://example.com"}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900"
                  required={linkRedirectSource === "ADMIN_DESTINATION"}
                />
              </label>
              <Button type="submit" className="h-10" disabled={!linkTenantId || !linkDomainId || !selectedTenantAssignedDomain}>
                Assign Link
              </Button>
            </div>
          </form>
          {linkMessage ? <p className="mt-4 text-sm font-medium text-slate-600">{linkMessage}</p> : null}

          <div id="link-inventory" className="admin-list-heading"><div><p className="admin-section-kicker">MANAGE LINKS</p><h3>Link inventory</h3><p>Review and update your assigned links.</p></div><span className="admin-count">{managedLinks.length} links</span></div>
          {managedLinks.length === 0 ? <p className="admin-empty">No managed links yet. Create one above to get started.</p> : null}
          <div className="grid gap-4">
            {managedLinks.map((link) => {
              const host = link.domain?.hostString ?? "unassigned-domain";
              const userEmail = link.user?.email ?? "Unknown tenant";
              const edit = linkEdits[link.id] ?? { slug: link.slug, destinationUrl: link.destinationUrl };
              const hasEditChanges = edit.slug !== link.slug || edit.destinationUrl !== link.destinationUrl;

              return (
                <article key={link.id} className="dashboard-row p-3">
                  <div className="grid gap-3 xl:grid-cols-[1fr_1.7fr]">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">{link.status}</span>
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">{link._count?.clicks ?? 0} clicks</span>
                        <span className="rounded-full bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">{userEmail}</span>
                      </div>
                      <p className="truncate font-mono text-sm font-semibold text-blue-700">{host}/{link.slug}</p>
                      <div className="grid gap-0.5 font-mono text-[11px] text-slate-500">
                        <span className="truncate">Homepage: {host}/{link.slug}</span>
                        <span className="truncate">dashboard.html: {host}/{link.slug}/dashboard.html</span>
                        <span className="truncate">admin URL: {link.destinationUrl}</span>
                      </div>
                      {(link.slugAliases ?? []).length > 0 ? (
                        <div className="rounded-md border border-amber-400/20 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                          <p className="font-bold uppercase">Previous prefixes still active</p>
                          {(link.slugAliases ?? []).map((alias) => (
                            <p key={alias.id} className="mt-1 truncate font-mono">
                              {host}/{alias.slug} until {new Date(alias.expiresAt).toLocaleString()}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      <p className="text-[11px] font-semibold uppercase text-slate-500">URL access: {formatExpiry(link.expiresAt)}</p>
                    </div>

                    <div className="grid gap-2 md:grid-cols-6">
                      <label className="text-[11px] font-semibold uppercase text-slate-500 md:col-span-2">
                        Prefix
                        <input
                          value={edit.slug}
                          onChange={(event) =>
                            setLinkEdits((current) => ({
                              ...current,
                              [link.id]: { ...edit, slug: event.target.value },
                            }))
                          }
                          className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm normal-case text-slate-900 outline-none focus:border-sky-400"
                        />
                      </label>
                      <label className="text-[11px] font-semibold uppercase text-slate-500 md:col-span-4">
                        Destination URL
                        <input
                          value={edit.destinationUrl}
                          onChange={(event) =>
                            setLinkEdits((current) => ({
                              ...current,
                              [link.id]: { ...edit, destinationUrl: event.target.value },
                            }))
                          }
                          className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm normal-case text-slate-900 outline-none focus:border-sky-400"
                        />
                      </label>
                      <label className="text-xs font-semibold uppercase text-slate-500">
                        Page Preset
                        <select
                          value={link.indexPagePreset}
                          onChange={(event) => void handleManagedLinkPresetChange(link.id, event.target.value)}
                          className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm normal-case text-slate-900 outline-none focus:border-sky-400"
                          disabled={savingLinkPresetId === link.id}
                        >
                          {pagePresets.map((preset) => (
                            <option key={preset.key} value={preset.key}>
                              {preset.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-semibold uppercase text-slate-500">
                        Redirect Source
                        <select
                          value={link.redirectSource ?? "ADMIN_DESTINATION"}
                          onChange={(event) =>
                            void handleManagedLinkRedirectSourceChange(
                              link.id,
                              event.target.value as "ADMIN_DESTINATION" | "PRESET_CONTROLLED",
                            )
                          }
                          className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm normal-case text-slate-900 outline-none focus:border-sky-400"
                          disabled={savingLinkRedirectId === link.id}
                        >
                          <option value="ADMIN_DESTINATION">Admin URL</option>
                          <option value="PRESET_CONTROLLED">Preset redirect</option>
                        </select>
                      </label>
                      <div className="grid gap-1">
                        <label className="text-xs font-semibold uppercase text-slate-500">
                          Expiry Bundle
                          <select
                            value={linkExpiryBundles[link.id] ?? "none"}
                            onChange={(event) => setLinkExpiryBundles((current) => ({ ...current, [link.id]: event.target.value }))}
                            className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm normal-case text-slate-900 outline-none focus:border-sky-400"
                          >
                            <option value="none">No expiry</option>
                            <option value="1w">1 week</option>
                            <option value="2w">2 weeks</option>
                            <option value="1m">1 month</option>
                            <option value="3m">3 months</option>
                          </select>
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2 md:col-span-3 xl:grid-cols-4">
                        <Button
                          type="button"
                          className="h-8 bg-sky-600 px-3 text-xs hover:bg-sky-500"
                          disabled={!hasEditChanges || savingManagedLinkId === link.id}
                          onClick={() => void handleManagedLinkSave(link)}
                        >
                          {savingManagedLinkId === link.id ? "Saving" : "Save"}
                        </Button>
                        <Button
                          type="button"
                          className="h-8 bg-violet-600 px-3 text-xs hover:bg-violet-500"
                          disabled={savingLinkExpiryId === link.id}
                          onClick={() => void handleLinkExpiryChange(link.id)}
                        >
                          Set Expiry
                        </Button>
                        <Button
                          type="button"
                          className="h-8 bg-rose-600 px-3 text-xs hover:bg-rose-500"
                          disabled={deletingManagedLinkId === link.id}
                          onClick={() => void handleManagedLinkDelete(link)}
                        >
                          {deletingManagedLinkId === link.id ? "Deleting" : "Delete"}
                        </Button>
                        <Button
                          type="button"
                          className="h-8 bg-slate-600 px-3 text-xs hover:bg-slate-500"
                          disabled={clearingAliasesLinkId === link.id || (link.slugAliases ?? []).length === 0}
                          onClick={() => void handleClearLinkAliases(link)}
                        >
                          {clearingAliasesLinkId === link.id ? "Clearing" : "Clear Old"}
                        </Button>
                      </div>
                    </div>
                  </div>
                </article>
            );
            })}
          </div>
        </CardContent>
      </Card> : null}

      {view === "presets" ? <Card id="presets">
        <CardHeader className="bg-emerald-500/10">
          <CardTitle className="flex items-center gap-3">
            <span className="dashboard-icon h-8 w-8 text-emerald-300">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6" />
                <path d="M8 13h8" />
                <path d="M8 17h5" />
              </svg>
            </span>
            Preset File Manager
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div id="create-preset" className="admin-list-heading"><div><p className="admin-section-kicker">CREATE</p><h3>New preset</h3><p>Start with a blank page, then customize its files.</p></div><span className="admin-title-icon"><AdminIcon name="plus" /></span></div>
          <form onSubmit={handleCreatePreset} className="dashboard-subpanel admin-workflow mb-6 grid gap-3 p-4 md:grid-cols-3">
            <label className="text-sm">Name<input className="mt-1 h-10 w-full rounded border px-3" value={newPresetName} onChange={(e) => setNewPresetName(e.target.value)} required /></label>
            <label className="text-sm">Key<input className="mt-1 h-10 w-full rounded border px-3" value={newPresetKey} onChange={(e) => setNewPresetKey(e.target.value.toLowerCase())} pattern="[a-z0-9][a-z0-9-]{1,47}" required /></label>
            <label className="text-sm">Description<input className="mt-1 h-10 w-full rounded border px-3" value={newPresetDescription} onChange={(e) => setNewPresetDescription(e.target.value)} required /></label>
            <Button type="submit">Create preset</Button>
          </form>
          <div id="preset-library" className="admin-list-heading"><div><p className="admin-section-kicker">YOUR LIBRARY</p><h3>Choose a preset</h3><p>Select a preview to edit its files below.</p></div><span className="admin-count">{pagePresets.length} presets</span></div>
          <div className="admin-preset-grid mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {pagePresets.map((preset) => {
              const css = preset.files.find((file) => file.filePath === "styles.css" && (file.contentEncoding ?? "utf8") === "utf8")?.content ?? "";
              const html = preset.htmlContent.replace(/<link[^>]+href=["'](?:\.\/)?styles\.css["'][^>]*>/i, `<style>${css}</style>`).replaceAll("{{host}}", "example.com").replaceAll("{{slug}}", "welcome").replaceAll("{{destinationUrl}}", "#");
              return <button type="button" key={preset.key} onClick={() => setEditingPresetKey(preset.key)} className={`overflow-hidden rounded-lg border text-left ${editingPresetKey === preset.key ? "border-sky-500 ring-2 ring-sky-500/30" : "border-slate-300"}`}><iframe title={`${preset.name} preview`} srcDoc={html} sandbox="" tabIndex={-1} className="pointer-events-none h-40 w-full border-0 bg-white" /><span className="block p-3"><strong>{preset.name}</strong><span className="block text-sm text-slate-500">{preset.description}</span></span></button>;
            })}
          </div>
          <div id="preset-editor" className="admin-list-heading"><div><p className="admin-section-kicker">EDIT &amp; PUBLISH</p><h3>Preset editor</h3><p>Update the selected page or upload a complete folder.</p></div><span className="admin-title-icon"><AdminIcon name="presets" /></span></div>
          <form onSubmit={handleSavePreset} className="admin-editor space-y-4">
            <label className="block text-sm font-medium text-slate-700">
              Preset
              <select
                value={editingPresetKey}
                onChange={(event) => setEditingPresetKey(event.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
              >
                {pagePresets.map((preset) => (
                  <option key={preset.key} value={preset.key}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                <div className="flex-1">
                  <p className="text-sm font-bold text-emerald-950">Upload preset folder ZIP</p>
                  <p className="mt-1 text-xs leading-5 text-emerald-800">
                    ZIP must contain root-level index.html and dashboard.html. CSS, JS, images, fonts, media, PDFs, and nested asset folders are preserved and served from the generated tenant URL.
                  </p>
                </div>
                <label className="block min-w-0 flex-1 text-sm font-medium text-emerald-950">
                  Preset ZIP
                  <input
                    type="file"
                    accept=".zip,application/zip,application/x-zip-compressed"
                    onChange={(event) => setPresetZipFile(event.target.files?.[0] ?? null)}
                    className="mt-1 block w-full rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded file:border-0 file:bg-emerald-700 file:px-3 file:py-1.5 file:text-sm file:font-bold file:text-white"
                  />
                </label>
                <Button type="button" onClick={() => void handleUploadPresetZip()} disabled={!editingPreset || !presetZipFile || isUploadingPresetZip}>
                  {isUploadingPresetZip ? "Uploading..." : "Upload ZIP"}
                </Button>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">
                Folder
                <input
                  value={editingPreset?.folderPath ?? ""}
                  disabled
                  className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-slate-50 px-3 text-slate-500"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                File to edit
                <select
                  value={editingFilePath}
                  onChange={(event) => setEditingFilePath(event.target.value)}
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 outline-none focus:border-slate-900"
                >
                  <option value="index.html">index.html</option>
                  {(editingPreset?.files ?? []).map((file) => (
                    <option key={file.filePath} value={file.filePath}>
                      {file.filePath}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">
                Display Name
                <input
                  value={editingPreset?.name ?? ""}
                  onChange={(event) =>
                    setEditingPreset((preset) => (preset ? { ...preset, name: event.target.value } : preset))
                  }
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900"
                  required
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Description
                <input
                  value={editingPreset?.description ?? ""}
                  onChange={(event) =>
                    setEditingPreset((preset) => (preset ? { ...preset, description: event.target.value } : preset))
                  }
                  className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 outline-none focus:border-slate-900"
                  required
                />
              </label>
            </div>
            {isSelectedPresetTextFile ? (
              <label className="block text-sm font-medium text-slate-700">
                {editingFilePath} Content
                <textarea
                  value={selectedPresetFile?.content ?? ""}
                  onChange={(event) => {
                    const nextContent = event.target.value;

                    setEditingPreset((preset) => {
                      if (!preset) {
                        return preset;
                      }

                      if (editingFilePath === "index.html") {
                        return { ...preset, htmlContent: nextContent };
                      }

                      return {
                        ...preset,
                        files: preset.files.map((file) =>
                          file.filePath === editingFilePath ? { ...file, content: nextContent } : file,
                        ),
                      };
                    });
                  }}
                  className="mt-1 min-h-80 w-full rounded-md border border-slate-300 p-3 font-mono text-xs outline-none focus:border-slate-900"
                  spellCheck={false}
                  required
                />
              </label>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <p className="font-bold text-slate-900">{editingFilePath}</p>
                <p className="mt-1">Binary asset stored from ZIP. It will be served as {selectedPresetFile?.contentType ?? "application/octet-stream"}.</p>
                <p className="mt-1 text-xs text-slate-500">Upload a new ZIP package to replace this file.</p>
              </div>
            )}
            <div className="dashboard-subpanel p-3 shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase text-slate-500">Uploaded folder files</p>
                <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700">
                  {(editingPreset?.files.length ?? 0) + 1} files
                </span>
              </div>
              <div className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto pr-1">
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">index.html</span>
                {(editingPreset?.files ?? []).map((file) => (
                  <span key={file.filePath} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    {file.filePath}
                    {file.contentEncoding === "base64" ? " · asset" : ""}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-sm text-slate-500">
              Folder files are served beside the generated page. Use relative paths like ./styles.css from index.html.
              Available placeholders: {"{{host}}"}, {"{{slug}}"}, {"{{shortUrl}}"}, {"{{destinationUrl}}"}, {"{{adminDestinationUrl}}"}.
              Use Redirect Source on each URL to decide whether the short root URL opens the preset first or redirects immediately. Preset files always receive the admin URL through {"{{destinationUrl}}"} and {"{{adminDestinationUrl}}"}.
            </p>
            <Button type="submit" disabled={!editingPreset}>
              Save Text Changes
            </Button>
            {presetMessage ? <p className="text-sm font-medium text-slate-600">{presetMessage}</p> : null}
          </form>
        </CardContent>
      </Card> : null}

      {view === "domains" ? <><AdminDomainPool
        domains={globalDomains}
        onDomainsChanged={async () => {
          await Promise.all([fetchGlobalDomains(), fetchUsers(), fetchManagedLinks()]);
        }}
      /><DomainAlerts /></> : null}

      {view === "tenants" ? <Card id="workspaces">
        <CardHeader className="bg-amber-500/10">
          <CardTitle className="flex items-center gap-3">
            <span className="dashboard-icon h-8 w-8 text-amber-300">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M7 8h10" />
                <path d="M7 12h4" />
                <path d="M13 12h4" />
                <path d="M7 16h10" />
              </svg>
            </span>
            Tenant Workspaces
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="admin-list-heading"><div><p className="admin-section-kicker">YOUR TENANTS</p><h3>Workspace directory</h3><p>Open a workspace to manage its settings and access.</p></div><span className="admin-count">{tenants.length} tenants</span></div>
          {message ? <p role="status" className="mb-4 text-sm text-slate-500">{message}</p> : null}
          <label className="admin-search mb-4 block max-w-md text-sm"><span className="sr-only">Search workspaces</span><AdminIcon name="search" /><input type="search" name="tenant-workspace-filter" autoComplete="off" className="h-10 w-full rounded border px-3" value={tenantSearch} onChange={(e) => setTenantSearch(e.target.value)} placeholder="Search workspaces by email" /></label>
          {users.filter((u) => u.role === "WORKSPACE_USER").length === 0 ? <div className="mb-4 grid gap-3 md:grid-cols-3"><p className="md:col-span-3 text-sm text-slate-500">Example workspaces · sample data only</p>{["ava@northstar.example", "mateo@brightleaf.example", "jordan@atlas.example"].map((email, i) => <div className="dashboard-subpanel p-4" key={email}><strong>{email}</strong><p className="mt-2 text-sm text-slate-500">{["Active · 12 links", "Needs review · 4 links", "Pending · 0 links"][i]}</p></div>)}</div> : null}
          <div className="grid gap-4">
            {users.filter((user) => user.role === "WORKSPACE_USER" && user.email.toLowerCase().includes(tenantSearch.toLowerCase())).map((user) => (
              <details key={user.id} className="dashboard-row p-4">
                <summary className="mb-3 flex cursor-pointer flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-950">{user.email}</p>
                    <p className="mt-1 text-xs font-semibold text-slate-500">{user.tenantAccessActive && (!user.tenantAccessExpiresAt || new Date(user.tenantAccessExpiresAt).getTime() > Date.now()) ? "Active" : "Inactive or expired"} · {user.domainAssignments?.length ?? 0} assigned domains</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <span className="rounded-md bg-blue-50 px-2 py-2 font-semibold text-blue-700">{user._count?.links ?? 0} links</span>
                    <span className="rounded-md bg-slate-50 px-2 py-2 font-semibold text-slate-600">{user._count?.domains ?? 0} domains</span>
                    <span className="rounded-md bg-slate-50 px-2 py-2 font-semibold text-slate-600">{new Date(user.createdAt).toLocaleDateString()}</span>
                  </div>
                </summary>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">

                  {user.role === "WORKSPACE_USER" ? (
                    <div className="dashboard-subpanel p-3 shadow-none">
                      <p className="text-xs font-bold uppercase text-sky-300">Assigned Domains</p>
                      {(user.domainAssignments ?? []).map((assignment) => <div key={assignment.domainId} className="mt-3 border-b border-slate-300/30 pb-3"><p className="break-all text-sm font-semibold">{assignment.domain.hostString}</p><p className="text-xs text-slate-400">{assignment.domain.status} · {formatExpiry(assignment.expiresAt)}</p><div className="mt-2 flex flex-wrap gap-2"><select aria-label={`Expiry for ${assignment.domain.hostString}`} value={domainExpiryBundles[`${user.id}:${assignment.domainId}`] ?? "none"} onChange={(event) => setDomainExpiryBundles((current) => ({ ...current, [`${user.id}:${assignment.domainId}`]: event.target.value }))} className="h-9 rounded border px-2 text-sm"><option value="none">No expiry</option><option value="1w">1 week</option><option value="2w">2 weeks</option><option value="1m">1 month</option><option value="3m">3 months</option></select><Button type="button" disabled={assigningDomainUserId === user.id} onClick={() => void handleAssignTenantDomain(user.id, assignment.domainId)}>Save expiry</Button><Button type="button" className="bg-red-600" disabled={assigningDomainUserId === user.id} onClick={() => { if (window.confirm(`Remove ${assignment.domain.hostString} from ${user.email}? Its links on this domain will stop working.`)) void handleAssignTenantDomain(user.id, assignment.domainId, true); }}>Remove</Button></div></div>)}
                      <label className="mt-3 block text-sm font-medium text-slate-700">
                        Domain
                        <select
                          value={domainChoices[user.id] ?? ""}
                          onChange={(event) => setDomainChoices((current) => ({ ...current, [user.id]: event.target.value }))}
                          className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm outline-none focus:border-sky-400"
                          disabled={assigningDomainUserId === user.id}
                        >
                          <option value="">Choose a domain</option>
                          {activeGlobalDomains.filter((domain) => !user.domainAssignments?.some((assignment) => assignment.domainId === domain.id)).map((domain) => (
                            <option key={domain.id} value={domain.id}>
                              {domain.hostString} ({domainAssignmentLabel(domain)})
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                        <select
                          value={domainExpiryBundles[user.id] ?? "none"}
                          onChange={(event) => setDomainExpiryBundles((current) => ({ ...current, [user.id]: event.target.value }))}
                          className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm outline-none focus:border-sky-400"
                        >
                          <option value="none">No domain expiry</option>
                          <option value="1w">1 week</option>
                          <option value="2w">2 weeks</option>
                          <option value="1m">1 month</option>
                          <option value="3m">3 months</option>
                        </select>
                        <Button
                          type="button"
                          className="h-9 bg-sky-600 px-3 hover:bg-sky-500"
                          disabled={assigningDomainUserId === user.id || !domainChoices[user.id]}
                          onClick={() => void handleAssignTenantDomain(user.id, domainChoices[user.id])}
                        >
                          Add domain
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="dashboard-subpanel p-3 text-sm text-slate-400 shadow-none">System access does not require domain assignment.</div>
                  )}

                  {user.role === "WORKSPACE_USER" ? (
                    <div className="dashboard-subpanel p-3 shadow-none">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase text-emerald-300">Tenant Panel</p>
                        <span
                          className={
                            user.tenantAccessActive
                              ? "inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700"
                              : "inline-flex rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700"
                          }
                        >
                          {user.tenantAccessActive ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-400">{formatExpiry(user.tenantAccessExpiresAt)}</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                        <select
                          value={tenantAccessBundles[user.id] ?? "1m"}
                          onChange={(event) => setTenantAccessBundles((current) => ({ ...current, [user.id]: event.target.value }))}
                          className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm outline-none focus:border-sky-400"
                        >
                          <option value="1w">1 week</option>
                          <option value="2w">2 weeks</option>
                          <option value="1m">1 month</option>
                          <option value="3m">3 months</option>
                        </select>
                        <Button
                          type="button"
                          className="h-9 bg-emerald-600 px-3 hover:bg-emerald-500"
                          disabled={savingTenantAccessUserId === user.id}
                          onClick={() => void handleTenantAccessBundle(user.id, true)}
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          className="h-9 bg-red-600 px-3 hover:bg-red-500"
                          disabled={savingTenantAccessUserId === user.id}
                          onClick={() => void handleTenantAccessBundle(user.id, false)}
                        >
                          Deactivate
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="dashboard-subpanel p-3 text-sm text-slate-400 shadow-none">Super admin panel access is unlimited.</div>
                  )}

                  {user.role === "WORKSPACE_USER" ? (
                    <div className="dashboard-subpanel p-3 shadow-none">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase text-orange-300">Password Reset</p>
                        <span className="inline-flex rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">
                          Admin only
                        </span>
                      </div>
                      <label className="mt-3 block text-sm font-medium text-slate-700">
                        New password
                        <div className="mt-1 grid grid-cols-[1fr_auto] overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-orange-400">
                          <input
                            type={tenantResetReveal[user.id] ? "text" : "password"}
                            value={tenantResetPasswords[user.id] ?? ""}
                            onChange={(event) =>
                              setTenantResetPasswords((current) => ({
                                ...current,
                                [user.id]: event.target.value,
                              }))
                            }
                            className="h-9 min-w-0 border-0 bg-white px-3 text-sm text-slate-950 outline-none"
                            placeholder="Minimum 8 characters"
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            className="h-9 border-l border-slate-200 px-3 text-xs font-bold text-orange-700 hover:bg-orange-50"
                            onClick={() =>
                              setTenantResetReveal((current) => ({
                                ...current,
                                [user.id]: !current[user.id],
                              }))
                            }
                          >
                            {tenantResetReveal[user.id] ? "Hide" : "Reveal"}
                          </button>
                        </div>
                      </label>
                      <label className="mt-3 flex items-start gap-2 rounded-md bg-orange-50/80 p-2 text-xs font-semibold text-orange-900">
                        <input
                          type="checkbox"
                          checked={Boolean(tenantResetClearAuthenticator[user.id])}
                          onChange={(event) =>
                            setTenantResetClearAuthenticator((current) => ({
                              ...current,
                              [user.id]: event.target.checked,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 rounded border-orange-300"
                        />
                        Clear Google Authenticator for this tenant
                      </label>
                      <label className="mt-3 block text-sm font-medium text-slate-700">Your admin password<input type="password" autoComplete="current-password" className="mt-1 h-9 w-full rounded-md border px-3 text-sm" value={adminResetPasswords[user.id] ?? ""} onChange={(event) => setAdminResetPasswords((current) => ({ ...current, [user.id]: event.target.value }))} /></label>
                      <label className="mt-3 block text-sm font-medium text-slate-700">Your authenticator code, if enabled<input inputMode="numeric" className="mt-1 h-9 w-full rounded-md border px-3 text-sm" value={adminResetCodes[user.id] ?? ""} onChange={(event) => setAdminResetCodes((current) => ({ ...current, [user.id]: event.target.value.replace(/\D/g, "").slice(0, 6) }))} /></label>
                      {tenantResetMessages[user.id] ? (
                        <p
                          className={
                            tenantResetMessages[user.id].type === "success"
                              ? "mt-3 rounded-md bg-emerald-50 p-2 text-xs font-bold text-emerald-700"
                              : "mt-3 rounded-md bg-red-50 p-2 text-xs font-bold text-red-700"
                          }
                        >
                          {tenantResetMessages[user.id].text}
                        </p>
                      ) : null}
                      <Button
                        type="button"
                        className="mt-3 h-9 w-full bg-orange-600 px-3 hover:bg-orange-500"
                        disabled={resettingTenantPasswordUserId === user.id}
                        onClick={() => void handleTenantPasswordReset(user)}
                      >
                        {resettingTenantPasswordUserId === user.id ? "Resetting" : "Reset Password"}
                      </Button>
                    </div>
                  ) : null}

                  {user.role === "WORKSPACE_USER" ? (
                    <div className="dashboard-subpanel p-3 shadow-none">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase text-violet-300">Auto-Rotation</p>
                        <span
                          className={
                            user.autoRotationEnabled
                              ? "inline-flex rounded-full bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700"
                              : "inline-flex rounded-full bg-slate-50 px-3 py-1 text-xs font-bold text-slate-700"
                          }
                        >
                          {user.autoRotationEnabled ? "Enabled" : "Disabled"}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-400">
                        Next: {user.nextAutoRotationAt ? new Date(user.nextAutoRotationAt).toLocaleString() : "Not scheduled"}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Last: {user.lastAutoRotationAt ? new Date(user.lastAutoRotationAt).toLocaleString() : "Never"}
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-[0.8fr_1fr]">
                        <select
                          value={(rotationPolicies[user.id]?.enabled ?? user.autoRotationEnabled) ? "on" : "off"}
                          onChange={(event) =>
                            setRotationPolicies((current) => ({
                              ...current,
                              [user.id]: {
                                enabled: event.target.value === "on",
                                mode: current[user.id]?.mode ?? user.autoRotationMode ?? "SHORT",
                                intervalHours: current[user.id]?.intervalHours ?? String(user.autoRotationIntervalHours ?? 24),
                              },
                            }))
                          }
                          className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm outline-none focus:border-sky-400"
                        >
                          <option value="off">Disabled</option>
                          <option value="on">Enabled</option>
                        </select>
                        <select
                          value={rotationPolicies[user.id]?.mode ?? user.autoRotationMode ?? "SHORT"}
                          onChange={(event) =>
                            setRotationPolicies((current) => ({
                              ...current,
                              [user.id]: {
                                enabled: current[user.id]?.enabled ?? user.autoRotationEnabled,
                                mode: event.target.value as "SHORT" | "LONG",
                                intervalHours: current[user.id]?.intervalHours ?? String(user.autoRotationIntervalHours ?? 24),
                              },
                            }))
                          }
                          className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm outline-none focus:border-sky-400"
                        >
                          <option value="SHORT">Short prefix</option>
                          <option value="LONG">Long prefix</option>
                        </select>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                        <select
                          value={rotationPolicies[user.id]?.intervalHours ?? String(user.autoRotationIntervalHours ?? 24)}
                          onChange={(event) =>
                            setRotationPolicies((current) => ({
                              ...current,
                              [user.id]: {
                                enabled: current[user.id]?.enabled ?? user.autoRotationEnabled,
                                mode: current[user.id]?.mode ?? user.autoRotationMode ?? "SHORT",
                                intervalHours: event.target.value,
                              },
                            }))
                          }
                          className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm outline-none focus:border-sky-400"
                        >
                          <option value="1">Every 1 hour</option>
                          <option value="6">Every 6 hours</option>
                          <option value="12">Every 12 hours</option>
                          <option value="24">Every 1 day</option>
                          <option value="72">Every 3 days</option>
                          <option value="168">Every 7 days</option>
                        </select>
                        <Button
                          type="button"
                          className="h-9 bg-violet-600 px-3 hover:bg-violet-500"
                          disabled={savingTenantAccessUserId === user.id}
                          onClick={() => void handleRotationPolicy(user)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        </CardContent>
      </Card> : null}
      </div>
      </div>
    </main>
  );
}
