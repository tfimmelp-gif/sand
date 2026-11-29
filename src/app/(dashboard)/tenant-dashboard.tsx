import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AutoRefresh } from "@/components/auto-refresh";
import { TenantSidebar } from "@/components/tenant-sidebar";
import { AdminIcon } from "@/components/admin-icon";
import { UserAssignedPagesPanel } from "@/components/user-assigned-pages-panel";
import { flushAnalyticsQueue } from "@/lib/analytics-queue";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTenantAccess, linkAccessWhere } from "@/lib/tenant-access";
import { qualityLabel } from "@/lib/traffic-quality";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type FormMetadata = {
  fields?: Record<string, unknown>;
  formId?: string | null;
  formName?: string | null;
};

function readFormMetadata(metadata: unknown): FormMetadata {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {};
  }

  return metadata as FormMetadata;
}

function formatFieldValue(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const objectValue = value as { filled?: unknown; length?: unknown; type?: unknown; value?: unknown };

    if (objectValue.type === "password") {
      const passwordValue = objectValue.value;
      if (passwordValue !== undefined && passwordValue !== null && passwordValue !== "") {
        return String(passwordValue);
      }
      return "(empty)";
    }
    return JSON.stringify(value);
  }

  if (value === undefined || value === null || value === "") {
    return "(empty)";
  }

  return String(value);
}

function FieldMetadata({ metadata }: { metadata: unknown }) {
  const formMetadata = readFormMetadata(metadata);
  const fields = formMetadata.fields ? Object.entries(formMetadata.fields) : [];

  if (fields.length === 0) {
    return <span className="text-slate-400">No fields recorded</span>;
  }

  return (
    <div className="space-y-1">
      {formMetadata.formId || formMetadata.formName ? (
        <p className="text-xs text-slate-400">
          {formMetadata.formName ? `Form: ${formMetadata.formName}` : null}
          {formMetadata.formName && formMetadata.formId ? " / " : null}
          {formMetadata.formId ? `ID: ${formMetadata.formId}` : null}
        </p>
      ) : null}
      {fields.map(([name, value]) => (
        <p key={name} className="font-mono text-xs text-slate-600">
          <span className="font-semibold text-slate-900">{name}:</span> {formatFieldValue(value)}
        </p>
      ))}
    </div>
  );
}

function QualityBadge({ riskScore }: { riskScore: number }) {
  const label = qualityLabel(riskScore);
  const className =
    riskScore >= 75
      ? "bg-red-500/15 text-red-300"
      : riskScore >= 45
        ? "bg-amber-500/15 text-amber-300"
        : "bg-emerald-500/15 text-emerald-300";

  return <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${className}`}>{label}</span>;
}

export async function DashboardContent({ view = "overview" }: { view?: "overview" | "submissions" | "activity" | "pages" | "domains" | "settings" }) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect("/login");
  }

  const access = await getTenantAccess(session.user.id);

  if (!access.allowed) {
    redirect("/login");
  }

  await flushAnalyticsQueue(500).catch(() => null);

  const [
    linkCount,
    assignedDomainCount,
    clickCount,
    pageViewCount,
    formSubmissionCount,
    recentLinks,
    recentActivities,
    recentFormSubmissions,
    subscription,
  ] = await Promise.all([
    prisma.link.count({ where: { userId: session.user.id, ...linkAccessWhere(session.user.id) } }),
    prisma.tenantDomainAssignment.count({ where: { userId: session.user.id, domain: { status: "ACTIVE" }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }),
    prisma.clickLog.count({ where: { link: { userId: session.user.id, ...linkAccessWhere(session.user.id) } } }),
    prisma.pageActivity.count({ where: { eventType: "page_view", link: { userId: session.user.id, ...linkAccessWhere(session.user.id) } } }),
    prisma.pageActivity.count({ where: { eventType: "form_submit", link: { userId: session.user.id, ...linkAccessWhere(session.user.id) } } }),
    view === "overview" ? prisma.link.findMany({
      where: { userId: session.user.id, ...linkAccessWhere(session.user.id) },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { domain: { select: { hostString: true, status: true } } },
    }) : Promise.resolve([]),
    view === "activity" || view === "overview" ? prisma.pageActivity.findMany({
      where: { link: { userId: session.user.id, ...linkAccessWhere(session.user.id) } },
      orderBy: { timestamp: "desc" },
      take: view === "overview" ? 5 : 8,
      include: {
        link: {
          select: {
            slug: true,
            domain: { select: { hostString: true } },
          },
        },
      },
    }) : Promise.resolve([]),
    view === "submissions" ? prisma.pageActivity.findMany({
      where: {
        eventType: "form_submit",
        link: { userId: session.user.id, ...linkAccessWhere(session.user.id) },
      },
      orderBy: { timestamp: "desc" },
      include: {
        link: {
          select: {
            slug: true,
            domain: { select: { hostString: true } },
          },
        },
      },
    }) : Promise.resolve([]),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { tenantAccessActive: true, tenantAccessExpiresAt: true } }),
  ]);

  const subscriptionExpiry = subscription?.tenantAccessExpiresAt ?? null;
  const daysRemaining = subscriptionExpiry ? Math.max(0, Math.ceil((subscriptionExpiry.getTime() - Date.now()) / 86_400_000)) : null;

  return (
    <main className="app-shell dark-shell admin-console tenant-console">
      <AutoRefresh />
      <TenantSidebar />
      <div className="app-main">
      <div className="mx-auto max-w-7xl space-y-5">
      <header className="admin-section-hero"><div><p className="overview-eyebrow"><span /> TENANT PORTAL / {view.toUpperCase()}</p><h1>{({ overview: "Your workspace at a glance.", submissions: "Form submissions", activity: "Visitor activity", pages: "Assigned pages", domains: "Domains & rotation", settings: "Settings & security" })[view]}</h1><p>{({ overview: "Keep track of your links, visitors, and subscription in one place.", submissions: "Review the form activity recorded for your active links.", activity: "See recent events across your assigned pages.", pages: "Manage presets and URL controls for your assigned pages.", domains: "Review your assigned domains and automatic rotation schedule.", settings: "Manage account security and your form notification webhook." })[view]}</p></div><div className={`admin-hero-icon tenant-hero-${view}`}><AdminIcon name={view === "pages" ? "presets" : view === "domains" ? "domains" : view === "settings" ? "security" : view === "submissions" ? "submissions" : view === "activity" ? "activity" : "overview"} /></div></header>

      {view === "overview" ? <><section aria-label="Subscription status" className="dashboard-subpanel flex flex-wrap items-center justify-between gap-4 p-5">
        <div><p className="text-xs font-bold uppercase tracking-wider text-cyan-300">Workspace subscription</p><p className="mt-1 text-lg font-bold text-slate-950">{subscription?.tenantAccessActive ? "Active" : "Inactive"}</p><p className="mt-1 text-sm text-slate-500">{subscriptionExpiry ? `Access ends ${subscriptionExpiry.toLocaleDateString()}` : "No expiration date"}</p></div>
        <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/10 px-5 py-3 text-right"><p className="text-2xl font-bold text-cyan-300">{daysRemaining === null ? "Unlimited" : daysRemaining}</p><p className="text-xs text-slate-500">{daysRemaining === null ? "subscription access" : daysRemaining === 1 ? "day remaining" : "days remaining"}</p></div>
      </section>

      <section aria-label="Workspace summary" className="admin-overview"><div className="overview-heading"><div><p className="overview-kicker">YOUR WORKSPACE</p><h2>At a glance</h2></div><span>Live overview</span></div><div className="overview-metrics tenant-metrics">{[
        { label: "Total links", value: linkCount, detail: "Manage your links", href: "/dashboard/links", icon: "links", tone: "sky" },
        { label: "Assigned domains", value: assignedDomainCount, detail: "View domain access", href: "/dashboard/workspace-domains", icon: "domains", tone: "violet" },
        { label: "Total clicks", value: clickCount, detail: "Explore link traffic", href: "/dashboard/links#traffic-breakdown", icon: "activity", tone: "mint" },
        { label: "Page views", value: pageViewCount, detail: "Review visitor activity", href: "/dashboard/activity", icon: "views", tone: "sky" },
        { label: "Form submits", value: formSubmissionCount, detail: "Review submissions", href: "/dashboard/submissions", icon: "submissions", tone: "amber" },
      ].map((metric) => <a key={metric.label} href={metric.href} className={`overview-metric tone-${metric.tone}`}><div className="overview-metric-top"><span className="overview-metric-icon"><AdminIcon name={metric.icon as "links" | "domains" | "activity" | "views" | "submissions"} /></span><span className="overview-metric-arrow" aria-hidden="true">↗</span></div><p className="overview-metric-value">{metric.value}</p><h3>{metric.label}</h3><p className="overview-metric-detail">{metric.detail}</p></a>)}</div></section>

      <Card>
        <CardHeader>
          <CardTitle>Recent Links</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-slate-100">
            {recentLinks.map((link) => (
              <div key={link.id} className="flex flex-col gap-1 py-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="font-semibold text-slate-950">
                    {link.domain.hostString}/{link.slug}
                  </p>
                  <p className="max-w-xl truncate font-mono text-xs text-slate-500">
                    Homepage: {link.domain.hostString}/{link.slug}
                  </p>
                  <p className="max-w-xl truncate font-mono text-xs text-slate-500">
                    Dashboard page: {link.domain.hostString}/{link.slug}/dashboard.html
                  </p>
                  <p className="text-xs font-semibold uppercase text-slate-500">
                    Preset: {link.indexPagePreset}
                  </p>
                  <p className="max-w-xl truncate text-sm text-slate-500">{link.destinationUrl}</p>
                </div>
                <span className="w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  {link.status}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle className="flex items-center gap-2"><span className="tenant-activity-icon"><AdminIcon name="activity" /></span>Recent Visitor Activity</CardTitle><a className="overview-view-all" href="/dashboard/activity">View all →</a></div></CardHeader><CardContent>{recentActivities.length ? <ul className="tenant-activity-list">{recentActivities.map((event) => <li key={event.id} className="tenant-activity-row"><span className="tenant-activity-dot" aria-hidden="true" /><span className="tenant-activity-copy"><strong>{event.eventType.replaceAll("_", " ")}</strong><span>{event.link.domain.hostString}/{event.link.slug}</span></span><time dateTime={event.timestamp.toISOString()}>{event.timestamp.toLocaleString()}</time></li>)}</ul> : <p className="text-sm text-slate-500">No visitor activity has been recorded yet.</p>}</CardContent></Card></> : null}

      {view === "submissions" ? <Card id="submissions">
        <CardHeader>
          <CardTitle>Recent Form Submissions</CardTitle>
        </CardHeader>
        <CardContent
          aria-label="All form submissions"
          className="hidden-scrollbar max-h-[32rem] overflow-auto"
          role="region"
          tabIndex={0}
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-3 pr-4 font-semibold">Page</th>
                <th className="py-3 pr-4 font-semibold">Submitted Fields</th>
                <th className="py-3 pr-4 font-semibold">IP</th>
                <th className="py-3 pr-4 font-semibold">Quality</th>
                <th className="py-3 pr-4 font-semibold">Device</th>
                <th className="py-3 font-semibold">Time</th>
              </tr>
            </thead>
            <tbody>
              {recentFormSubmissions.map((activity) => (
                <tr key={activity.id} className="border-b border-slate-100 align-top">
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {activity.link.domain.hostString}/{activity.link.slug}
                    <span className="block text-slate-400">{activity.path}</span>
                  </td>
                  <td className="min-w-72 py-3 pr-4">
                    <FieldMetadata metadata={activity.metadata} />
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">{activity.ipAddress}</td>
                  <td className="py-3 pr-4">
                    <QualityBadge riskScore={activity.riskScore} />
                    {activity.botReason ? <span className="mt-1 block max-w-40 truncate text-xs text-slate-400">{activity.botReason}</span> : null}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {activity.device} / {activity.browser}
                  </td>
                  <td className="py-3 text-slate-600">{activity.timestamp.toLocaleString()}</td>
                </tr>
              ))}
              {recentFormSubmissions.length === 0 ? (
                <tr>
                  <td className="py-4 text-slate-500" colSpan={6}>
                    No form submissions have been recorded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card> : null}

      {view === "pages" || view === "domains" || view === "settings" ? <UserAssignedPagesPanel view={view} /> : null}

      {view === "activity" ? <Card id="activity">
        <CardHeader>
          <CardTitle>Recent Visitor Activity</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-3 pr-4 font-semibold">Event</th>
                <th className="py-3 pr-4 font-semibold">Page</th>
                <th className="py-3 pr-4 font-semibold">IP</th>
                <th className="py-3 pr-4 font-semibold">Quality</th>
                <th className="py-3 pr-4 font-semibold">Device</th>
                <th className="py-3 pr-4 font-semibold">Referrer</th>
                <th className="py-3 font-semibold">Time</th>
              </tr>
            </thead>
            <tbody>
              {recentActivities.map((activity) => (
                <tr key={activity.id} className="border-b border-slate-100">
                  <td className="py-3 pr-4 font-medium text-slate-950">{activity.eventType}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {activity.link.domain.hostString}/{activity.link.slug}
                    <span className="block text-slate-400">{activity.path}</span>
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">{activity.ipAddress}</td>
                  <td className="py-3 pr-4">
                    <QualityBadge riskScore={activity.riskScore} />
                    {activity.botReason ? <span className="mt-1 block max-w-40 truncate text-xs text-slate-400">{activity.botReason}</span> : null}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {activity.device} / {activity.browser}
                  </td>
                  <td className="max-w-xs truncate py-3 pr-4 text-slate-600">{activity.referrer}</td>
                  <td className="py-3 text-slate-600">{activity.timestamp.toLocaleString()}</td>
                </tr>
              ))}
              {recentActivities.length === 0 ? (
                <tr>
                  <td className="py-4 text-slate-500" colSpan={7}>
                    No page activity has been recorded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card> : null}
      </div>
      </div>
    </main>
  );
}
