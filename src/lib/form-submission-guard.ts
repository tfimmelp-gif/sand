import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";

export const FORM_SUBMISSION_LIMIT = 4;
export const FORM_SUBMISSION_WINDOW_SECONDS = 15 * 60;

type SubmissionGuardResult =
  | { allowed: true; reservation: FormSubmissionReservation | null }
  | { allowed: false; retryAfterSeconds: number };

export type FormSubmissionReservation = {
  key: string;
  storage: "redis" | "local";
};

const localReservations = new Map<string, { count: number; expiresAt: number }>();

export async function checkFormSubmissionAllowed(linkId: string, ipAddress: string): Promise<SubmissionGuardResult> {
  // Do not treat every visitor whose address could not be resolved as the same person.
  if (!ipAddress || ipAddress === "Unknown") {
    return { allowed: true, reservation: null };
  }

  const now = Date.now();
  const windowMs = FORM_SUBMISSION_WINDOW_SECONDS * 1_000;
  const recentSubmissions = await prisma.pageActivity.findMany({
    where: {
      linkId,
      eventType: "form_submit",
      ipAddress,
      timestamp: { gte: new Date(now - windowMs) },
    },
    orderBy: { timestamp: "asc" },
    take: FORM_SUBMISSION_LIMIT,
    select: { timestamp: true },
  });

  if (recentSubmissions.length >= FORM_SUBMISSION_LIMIT) {
    const oldestSubmission = recentSubmissions[0];
    const retryAfterSeconds = Math.max(
      Math.ceil((oldestSubmission.timestamp.getTime() + windowMs - now) / 1_000),
      1,
    );
    return { allowed: false, retryAfterSeconds };
  }

  const key = `form-submission-reservations:${linkId}:${ipAddress}`;
  const availableSlots = FORM_SUBMISSION_LIMIT - recentSubmissions.length;

  try {
    const reservations = await redis.incr(key);

    if (reservations === 1) {
      await redis.expire(key, FORM_SUBMISSION_WINDOW_SECONDS);
    }

    if (reservations <= availableSlots) {
      return { allowed: true, reservation: { key, storage: "redis" } };
    }

    await releaseRedisReservation(key);
    const ttl = await redis.ttl(key);
    return { allowed: false, retryAfterSeconds: ttl > 0 ? ttl : FORM_SUBMISSION_WINDOW_SECONDS };
  } catch (error) {
    console.warn("form submission Redis guard unavailable; using process-local fallback", { linkId, error });
    const current = localReservations.get(key);
    const bucket = !current || current.expiresAt <= now ? { count: 0, expiresAt: now + windowMs } : current;

    if (bucket.count >= availableSlots) {
      localReservations.set(key, bucket);
      return {
        allowed: false,
        retryAfterSeconds: Math.max(Math.ceil((bucket.expiresAt - now) / 1_000), 1),
      };
    }

    bucket.count += 1;
    localReservations.set(key, bucket);
    return { allowed: true, reservation: { key, storage: "local" } };
  }
}

export async function releaseFormSubmissionReservation(reservation: FormSubmissionReservation | null) {
  if (!reservation) {
    return;
  }

  if (reservation.storage === "local") {
    const bucket = localReservations.get(reservation.key);
    if (!bucket || bucket.count <= 1) {
      localReservations.delete(reservation.key);
    } else {
      bucket.count -= 1;
      localReservations.set(reservation.key, bucket);
    }
    return;
  }

  try {
    await releaseRedisReservation(reservation.key);
  } catch (error) {
    console.warn("form submission Redis reservation release failed", { key: reservation.key, error });
  }
}

async function releaseRedisReservation(key: string) {
  const remaining = await redis.decr(key);
  if (remaining <= 0) {
    await redis.del(key);
  }
}