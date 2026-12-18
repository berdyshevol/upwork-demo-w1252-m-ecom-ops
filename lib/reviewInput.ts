import { investigate } from "./agent";
import { caseById } from "./data";
import type { AgentResult, ExceptionCase } from "./types";

/** Validated body of POST /api/review and each poll: only a known case id is accepted. */
export function readReviewInput(body: unknown): { ok: true; c: ExceptionCase; r: AgentResult } | { ok: false; status: 400; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as { caseId?: unknown };
  const id = typeof b.caseId === "string" ? b.caseId : "";
  const c = /^(EX|EV)-\d{2,5}$/.test(id) ? caseById(id) : undefined;
  if (!c) return { ok: false, status: 400, error: "Unknown case." };
  return { ok: true, c, r: investigate(c) };
}
