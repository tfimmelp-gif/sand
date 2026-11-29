import { prisma } from "@/lib/prisma";
import { isExpired } from "@/lib/expiration";

export function tenantAccessWhere(now = new Date()) {
  return {
    tenantAccessActive: true,
    OR: [{ tenantAccessExpiresAt: null }, { tenantAccessExpiresAt: { gt: now } }],
  };
}

export function assignedDomainAccessWhere(now = new Date()) {
  return {
    domainAssignments: { some: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], domain: { status: "ACTIVE" as const } } },
  };
}

export function linkAccessWhere(userId: string, now = new Date()) {
  return {
    status: "ACTIVE" as const,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    user: tenantAccessWhere(now),
    domain: { status: "ACTIVE" as const, tenantAssignments: { some: { userId, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } },
  };
}

// History remains visible to its owner when a link's former domain is unassigned.
// This must not be used to authorize link edits, rotation, or public routing.
export function tenantHistoryLinkWhere(userId: string, now = new Date()) {
  return {
    userId,
    status: "ACTIVE" as const,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    user: {
      AND: [
        tenantAccessWhere(now),
        { domainAssignments: { some: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } },
      ],
    },
  };
}

export function publicLinkAccessWhere(host: string, now = new Date()) {
  return {
    status: "ACTIVE" as const,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    domain: {
      hostString: host,
      status: "ACTIVE" as const,
    },
    user: {
      AND: [
        tenantAccessWhere(now),
        {
          domainAssignments: { some: { domain: { hostString: host, status: "ACTIVE" as const }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } },
        },
      ],
    },
  };
}

export async function getTenantAccess(userId: string) {
  const tenant = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      tenantAccessActive: true,
      tenantAccessExpiresAt: true,
      assignedDomainId: true,
      assignedDomainExpiresAt: true,
    },
  });

  if (!tenant) {
    return {
      allowed: false,
      reason: "Tenant not found.",
    };
  }

  if (tenant.role !== "WORKSPACE_USER") {
    return {
      allowed: true,
      reason: null,
    };
  }

  if (!tenant.tenantAccessActive) {
    return {
      allowed: false,
      reason: "Tenant access is inactive. Ask the admin to approve a new access bundle.",
    };
  }

  if (isExpired(tenant.tenantAccessExpiresAt)) {
    return {
      allowed: false,
      reason: "Tenant access has expired. Ask the admin to approve a new access bundle.",
    };
  }

  return {
    allowed: true,
    reason: null,
  };
}
