import { callByok, MODELS, readByok } from "./byok";
import { buildCasePrompt, parseCaseReview, type CaseReview } from "./caseModel";
import type { AgentResult, ExceptionCase } from "./types";

/**
 * Browser side of the live model review. BYOK first (browser -> provider,
 * key never reaches this site), otherwise the author's shared gateway via
 * /api/review. Results are cached per case in sessionStorage so clicking
 * around the queue does not re-run the model (the gateway allows ~6 calls
 * per minute per visitor).
 */
export type LiveOutcome =
  | { kind: "done"; via: string; review: CaseReview }
  | { kind: "fallback"; message: string; retryable: boolean };

const POLL_MS = 2500;
const POLL_LIMIT_MS = 120_000;
const CACHE = "nw-live-review-v1:";

export function cachedReview(caseId: string): LiveOutcome | null {
  try {
    const v = sessionStorage.getItem(CACHE + caseId);
    return v ? (JSON.parse(v) as LiveOutcome) : null;
  } catch {
    return null;
  }
}

function remember(caseId: string, o: LiveOutcome): LiveOutcome {
  if (o.kind === "done") {
    try {
      sessionStorage.setItem(CACHE + caseId, JSON.stringify(o));
    } catch {
      /* ignore */
    }
  }
  return o;
}

export function forgetReview(caseId: string) {
  try {
    sessionStorage.removeItem(CACHE + caseId);
  } catch {
    /* ignore */
  }
}

export function liveVia(): string {
  const k = readByok();
  return k ? `${MODELS[k.provider].label} ${k.model}, your key` : "author's shared model via keyless gateway";
}

export async function runCaseReview(c: ExceptionCase, r: AgentResult, alive: () => boolean = () => true): Promise<LiveOutcome> {
  const key = readByok();
  const via = liveVia();
  const unreadable: LiveOutcome = { kind: "fallback", message: "The model's answer could not be read, so the instant rules result stands.", retryable: true };
  if (key) {
    try {
      const raw = await callByok(key, buildCasePrompt(c, r));
      const review = parseCaseReview(raw, r.trace.length);
      return review ? remember(c.id, { kind: "done", via, review }) : unreadable;
    } catch (e) {
      return { kind: "fallback", message: `${(e as Error).message}. The instant rules result stands.`, retryable: true };
    }
  }
  try {
    const res = await fetch("/api/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ caseId: c.id }) });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string; reason?: string };
    if (!res.ok || !body.id) {
      if (body.reason === "off") return { kind: "fallback", message: "Live model is off on this deploy; the instant rules result stands. Add your own key on the Try page to use a model.", retryable: false };
      if (body.reason === "rate_limited") return { kind: "fallback", message: "The shared model is busy (rate limit); the instant rules result stands. Try again in a minute.", retryable: true };
      return { kind: "fallback", message: `${body.error ?? "Live model unavailable"}. The instant rules result stands.`, retryable: true };
    }
    const started = Date.now();
    while (alive() && Date.now() - started < POLL_LIMIT_MS) {
      await new Promise((ok) => setTimeout(ok, POLL_MS));
      if (!alive()) break;
      const p = await fetch(`/api/review/${body.id}`, { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ caseId: c.id }) });
      const j = (await p.json().catch(() => ({ status: "error", message: "Bad response" }))) as { status: string; parsed?: boolean; review?: CaseReview; message?: string };
      if (j.status === "running") continue;
      if (j.status === "done" && j.parsed && j.review) return remember(c.id, { kind: "done", via, review: j.review });
      if (j.status === "done") return unreadable;
      return { kind: "fallback", message: `${j.message ?? "Live model failed"}. The instant rules result stands.`, retryable: true };
    }
    return { kind: "fallback", message: "The live model took too long; the instant rules result stands.", retryable: true };
  } catch {
    return { kind: "fallback", message: "The live model is unreachable; the instant rules result stands.", retryable: true };
  }
}
