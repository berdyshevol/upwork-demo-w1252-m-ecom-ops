import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * Binds a shared-model job to the browser that started it.
 *
 * The gateway's job ids are small sequential numbers, so the demo never shows
 * them to the browser. POST /api/assess returns a random handle (UUID) and
 * sets an httpOnly cookie `ans_<handle>` = `<jobId>.<hmac>`, where the HMAC
 * (key: DEMO_HANDLE_SECRET) covers handle and job id. POST /api/assess/<handle>
 * polls only when that cookie is present and its signature verifies, so
 * another visitor can neither guess a handle nor forge a cookie for someone
 * else's job. DEMO_HANDLE_SECRET is a signing key for this check only, not a
 * credential for any service; without it the shared path is off.
 */
export const HANDLE_COOKIE_PREFIX = "ans_";
export const HANDLE_TTL_SECONDS = 600;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isHandle(h: string): boolean {
  return UUID.test(h);
}

export function newHandle(): string {
  return randomUUID();
}

function sign(secret: string, handle: string, jobId: string): string {
  return createHmac("sha256", secret).update(`${handle}:${jobId}`).digest("base64url");
}

export function cookieValue(secret: string, handle: string, jobId: string): string {
  return `${jobId}.${sign(secret, handle, jobId)}`;
}

export type Verified = { ok: true; jobId: string } | { ok: false; status: 403 | 404 };

/** Checks the cookie sent for `handle`; returns the gateway job id when it is genuine. */
export function verifyCookie(secret: string, handle: string, value: string | undefined): Verified {
  if (!value) return { ok: false, status: 404 };
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return { ok: false, status: 403 };
  const jobId = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(sign(secret, handle, jobId));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, status: 403 };
  return { ok: true, jobId };
}
