/**
 * Best-effort limits for starting shared-model jobs: per IP, plus a global
 * per-instance cap.
 *
 * Deliberately in-memory, which ADR 0001 says does not hold across serverless
 * instances: each instance counts on its own, so the effective limit is looser
 * than written. Acceptable only because nothing a visitor sees depends on it;
 * the authoritative limits (per-IP and global) live in the shared gateway.
 */
export interface LimiterOptions {
  windowMs: number;
  perIp: number;
  global: number;
  maxKeys: number;
}

export const DEFAULT_LIMITS: LimiterOptions = { windowMs: 60_000, perIp: 5, global: 20, maxKeys: 5000 };

export function createLimiter(opts: LimiterOptions = DEFAULT_LIMITS) {
  // Map keeps insertion order; every call re-inserts its key, so iteration goes least- to most-recently used.
  const hits = new Map<string, number[]>();
  let global: number[] = [];
  const live = (ts: number[], now: number) => ts.filter((t) => now - t < opts.windowMs);

  /** Drops expired keys first, then the least recently used. Never clears live limits wholesale. */
  function evict(now: number) {
    for (const [k, ts] of hits) if (live(ts, now).length === 0) hits.delete(k);
    for (const k of hits.keys()) {
      if (hits.size < opts.maxKeys) break;
      hits.delete(k);
    }
  }

  function allow(ip: string, now = Date.now()): boolean {
    global = live(global, now);
    const recent = live(hits.get(ip) ?? [], now);
    hits.delete(ip);
    if (hits.size >= opts.maxKeys) evict(now);
    const ok = recent.length < opts.perIp && global.length < opts.global;
    if (ok) {
      recent.push(now);
      global.push(now);
    }
    hits.set(ip, recent);
    return ok;
  }

  return { allow, size: () => hits.size };
}

const instance = createLimiter();
export const allow = instance.allow;

/**
 * x-real-ip is set by Vercel's edge and cannot be overridden by the client.
 * x-forwarded-for is client-controllable, so it is never used; without
 * x-real-ip everyone shares one "unknown" bucket.
 */
export function clientIp(req: Request): string {
  const ip = req.headers.get("x-real-ip")?.trim();
  return ip ? ip.slice(0, 64) : "unknown";
}
