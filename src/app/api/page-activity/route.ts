import { NextResponse } from "next/server";

import { persistAnalyticsEvent } from "@/lib/analytics-queue";
import { checkFormSubmissionAllowed, releaseFormSubmissionReservation } from "@/lib/form-submission-guard";
import { resolvePublicLinkMetadata } from "@/lib/public-link";
import { getRequestIp, normalizeHost, parseUserAgent } from "@/lib/request-insights";
import { evaluateTrafficQuality } from "@/lib/traffic-quality";

export async function POST(req: Request) {
  const payload = (await req.json().catch(() => ({}))) as {
    host?: string;
    slug?: string;
    eventType?: string;
    path?: string;
    metadata?: unknown;
  };
  const host = normalizeHost(payload.host || req.headers.get("host") || "");

  if (!host || !payload.slug || !payload.eventType) {
    return corsJson({ error: "Missing activity context." }, { status: 400 });
  }

  if (!["form_submit"].includes(payload.eventType)) {
    return corsJson({ error: "Unsupported activity type." }, { status: 400 });
  }

  const link = await resolvePublicLinkMetadata(host, payload.slug);

  if (!link) {
    console.warn("page-activity unresolved link", { host, slug: payload.slug, eventType: payload.eventType });
    return corsJson({ ok: true, recorded: false, reason: "link_not_found" });
  }

  const ipAddress = getRequestIp(req.headers);
  const submissionGuard = await checkFormSubmissionAllowed(link.linkId, ipAddress);

  if (!submissionGuard.allowed) {
    return corsJson(
      { error: "This IP reached the form submission limit for this link.", recorded: false, reason: "ip_submission_limit" },
      {
        status: 429,
        headers: { "Retry-After": String(submissionGuard.retryAfterSeconds) },
      },
    );
  }

  const userAgent = parseUserAgent(req.headers.get("user-agent") ?? "");
  const trafficQuality = evaluateTrafficQuality({
    accept: req.headers.get("accept"),
    country: req.headers.get("cf-ipcountry"),
    ipAddress,
    referrer: req.headers.get("referer"),
    userAgent: req.headers.get("user-agent"),
  });

  try {
    await persistAnalyticsEvent({
      kind: "page_activity",
      linkId: link.linkId,
      host,
      slug: payload.slug,
      eventType: payload.eventType,
      path: payload.path || "/",
      ipAddress,
      country: req.headers.get("cf-ipcountry") || "Unknown",
      city: req.headers.get("x-vercel-ip-city") || "Unknown",
      referrer: req.headers.get("referer") || "Direct",
      metadata: payload.metadata,
      userAgent: req.headers.get("user-agent"),
      ...trafficQuality,
      ...userAgent,
    });
  } catch (error) {
    console.error("page-activity record failed", error);
    return corsJson({ error: "Unable to record activity." }, { status: 500 });
  } finally {
    await releaseFormSubmissionReservation(submissionGuard.reservation);
  }

  if (process.env.ANALYTICS_DEBUG === "true") {
    console.info("page-activity recorded", { host, slug: payload.slug, eventType: payload.eventType, linkId: link.linkId });
  }

  return corsJson({ ok: true, recorded: true });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

function corsJson(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  for (const [key, value] of Object.entries(corsHeaders())) {
    response.headers.set(key, value);
  }
  return response;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  };
}
