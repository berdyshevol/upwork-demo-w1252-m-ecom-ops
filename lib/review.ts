import { validateAction, type GuardContext, type GuardResult } from "./guard";
import type { AgentResult, ProposedAction } from "./types";

/**
 * Reviewer decisions and the audit log. Pure functions over a plain state
 * object; the browser keeps that object in localStorage (ADR 0001: visitor
 * state lives with the visitor, never in server memory).
 */
export interface ActionDecision {
  status: "approved" | "rejected";
  by: string;
  at: string;
  amountUsd?: number;
  note?: string;
}

export type AuditOutcome = "approved" | "rejected" | "edited" | "refused" | "taken_over" | "proposed";

export interface AuditEntry {
  at: string;
  by: string;
  caseId: string;
  action: string;
  outcome: AuditOutcome;
  detail: string;
}

export interface ReviewState {
  reviewer: string;
  decisions: Record<string, ActionDecision>;
  edits: Record<string, { amountUsd?: number; body?: string }>;
  manual: Record<string, ProposedAction[]>;
  takeovers: Record<string, { by: string; at: string }>;
  audit: AuditEntry[];
}

export const EMPTY_REVIEW: ReviewState = { reviewer: "J. Rivera (ops reviewer)", decisions: {}, edits: {}, manual: {}, takeovers: {}, audit: [] };
export const AUDIT_LIMIT = 200;

const log = (s: ReviewState, e: AuditEntry): AuditEntry[] => [e, ...s.audit].slice(0, AUDIT_LIMIT);

const isRefund = (t: string) => t === "refund_partial" || t === "refund_full";

/** Sum of refunds a reviewer has approved on this case, optionally excluding one action. */
export function approvedRefunds(s: ReviewState, r: AgentResult, excludeKey?: string): number {
  return [...r.actions, ...(s.manual[r.caseId] ?? [])]
    .filter((a) => isRefund(a.type) && a.key !== excludeKey && s.decisions[a.key]?.status === "approved")
    .reduce((sum, a) => sum + (s.decisions[a.key]?.amountUsd ?? 0), 0);
}

/** Guard context for one case. Counts refunds already approved, so two approvals cannot add up past the balance or cap. */
export function guardContext(r: AgentResult, s?: ReviewState, excludeKey?: string): GuardContext {
  return { policy: r.policy, refundable: r.refundable, shipped: r.shipped, approvedRefunds: s ? approvedRefunds(s, r, excludeKey) : 0 };
}

/** The action as the reviewer currently sees it (agent draft + reviewer edits). */
export function effectiveAction(s: ReviewState, a: ProposedAction): ProposedAction {
  const e = s.edits[a.key];
  if (!e) return a;
  const out = { ...a, ...(e.body !== undefined ? { body: e.body } : {}) };
  if (e.amountUsd !== undefined) {
    out.amountUsd = e.amountUsd;
    // keep the title in step with the edited amount
    out.label = a.label.replace(/\$\d[\d,]*(\.\d+)?/, () => `$${e.amountUsd!.toFixed(2)}`);
  }
  return out;
}

export function actionsFor(s: ReviewState, r: AgentResult): ProposedAction[] {
  return [...r.actions, ...(s.manual[r.caseId] ?? [])].map((a) => effectiveAction(s, a));
}

export type Outcome = { state: ReviewState; result: GuardResult };

export function approve(s: ReviewState, r: AgentResult, a: ProposedAction, now: string): Outcome {
  const by = s.reviewer.trim();
  if (!by) return { state: s, result: { ok: false, reason: "Enter the reviewer's name before approving." } };
  if (s.decisions[a.key]) return { state: s, result: { ok: false, reason: "This action was already decided." } };
  const act = effectiveAction(s, a);
  const check = validateAction(act, guardContext(r, s, a.key));
  if (!check.ok) {
    return { state: { ...s, audit: log(s, { at: now, by, caseId: r.caseId, action: act.label, outcome: "refused", detail: check.reason }) }, result: check };
  }
  return {
    state: {
      ...s,
      decisions: { ...s.decisions, [a.key]: { status: "approved", by, at: now, amountUsd: act.amountUsd } },
      audit: log(s, { at: now, by, caseId: r.caseId, action: act.label, outcome: "approved", detail: `Executed (simulated): would call ${act.wouldCall}${act.amountUsd !== undefined ? `, amount $${act.amountUsd.toFixed(2)}` : ""}` }),
    },
    result: { ok: true },
  };
}

export function reject(s: ReviewState, r: AgentResult, a: ProposedAction, now: string, note = ""): Outcome {
  const by = s.reviewer.trim();
  if (!by) return { state: s, result: { ok: false, reason: "Enter the reviewer's name first." } };
  if (s.decisions[a.key]) return { state: s, result: { ok: false, reason: "This action was already decided." } };
  return {
    state: {
      ...s,
      decisions: { ...s.decisions, [a.key]: { status: "rejected", by, at: now, note } },
      audit: log(s, { at: now, by, caseId: r.caseId, action: a.label, outcome: "rejected", detail: note ? `Rejected: ${note}` : "Rejected, nothing executed" }),
    },
    result: { ok: true },
  };
}

/** Reviewer changes an amount or message. Amount edits are re-checked by the guard before they are accepted. */
export function edit(s: ReviewState, r: AgentResult, a: ProposedAction, change: { amountUsd?: number; body?: string }, now: string): Outcome {
  const by = s.reviewer.trim() || "unknown reviewer";
  if (s.decisions[a.key]) return { state: s, result: { ok: false, reason: "This action was already decided." } };
  const before = effectiveAction(s, a);
  const next = { ...before, ...change };
  const check = validateAction(next, guardContext(r, s, a.key));
  if (!check.ok) {
    return { state: { ...s, audit: log(s, { at: now, by, caseId: r.caseId, action: before.label, outcome: "refused", detail: `Edit refused: ${check.reason}` }) }, result: check };
  }
  const edits = { ...s.edits, [a.key]: { ...s.edits[a.key], ...change } };
  const after = effectiveAction({ ...s, edits }, a);
  const detail = change.amountUsd !== undefined
    ? `Amount changed from $${(before.amountUsd ?? 0).toFixed(2)} to $${change.amountUsd.toFixed(2)}`
    : "Message text edited";
  return {
    state: { ...s, edits, audit: log(s, { at: now, by, caseId: r.caseId, action: after.label, outcome: "edited", detail }) },
    result: { ok: true },
  };
}

/** A reviewer proposes an action by hand. It goes through the same guard; anything off the allow-list is refused and logged. */
export function proposeManual(
  s: ReviewState,
  r: AgentResult,
  type: string,
  amountUsd: number | undefined,
  now: string,
  from?: { label: string; body?: string; source: "model" },
): Outcome {
  const by = s.reviewer.trim() || "unknown reviewer";
  const check = validateAction({ type, amountUsd }, guardContext(r, s));
  if (!check.ok) {
    return { state: { ...s, audit: log(s, { at: now, by, caseId: r.caseId, action: type, outcome: "refused", detail: check.reason }) }, result: check };
  }
  const list = s.manual[r.caseId] ?? [];
  const action: ProposedAction = {
    key: `${r.caseId}:manual:${list.length + 1}`,
    type: type as ProposedAction["type"],
    label: from
      ? `${from.label}${amountUsd !== undefined && !/\$\d/.test(from.label) ? ` $${amountUsd.toFixed(2)}` : ""} (from live model)`
      : `${type.replace(/_/g, " ")}${amountUsd !== undefined ? ` $${amountUsd.toFixed(2)}` : ""} (added by reviewer)`,
    amountUsd,
    body: from?.body,
    target: r.actions[0]?.target ?? r.caseId,
    wouldCall: r.actions.find((x) => x.type === type)?.wouldCall ?? "same connector as the agent's drafts",
  };
  return {
    state: { ...s, manual: { ...s.manual, [r.caseId]: [...list, action] }, audit: log(s, { at: now, by, caseId: r.caseId, action: action.label, outcome: "proposed", detail: from ? "Live model draft added to the approval queue; still needs approval" : "Added as a draft; still needs approval" }) },
    result: { ok: true },
  };
}

export function takeOver(s: ReviewState, r: AgentResult, now: string): Outcome {
  const by = s.reviewer.trim();
  if (!by) return { state: s, result: { ok: false, reason: "Enter the reviewer's name first." } };
  return {
    state: { ...s, takeovers: { ...s.takeovers, [r.caseId]: { by, at: now } }, audit: log(s, { at: now, by, caseId: r.caseId, action: "Escalation", outcome: "taken_over", detail: `Took over from the agent (${r.escalateTo})` }) },
    result: { ok: true },
  };
}

export type CaseStatus = "Needs approval" | "Approved" | "Reviewed" | "Escalated" | "Taken over";

export function caseStatus(s: ReviewState, r: AgentResult): CaseStatus {
  if (r.decision === "abstain") return s.takeovers[r.caseId] ? "Taken over" : "Escalated";
  const acts = actionsFor(s, r);
  const ds = acts.map((a) => s.decisions[a.key]);
  if (ds.some((d) => !d)) return "Needs approval";
  return ds.every((d) => d?.status === "approved") ? "Approved" : "Reviewed";
}

export function parseReviewState(raw: string | null): ReviewState {
  if (!raw) return EMPTY_REVIEW;
  try {
    const v = JSON.parse(raw) as Partial<ReviewState>;
    return {
      reviewer: typeof v.reviewer === "string" ? v.reviewer : EMPTY_REVIEW.reviewer,
      decisions: v.decisions && typeof v.decisions === "object" ? v.decisions : {},
      edits: v.edits && typeof v.edits === "object" ? v.edits : {},
      manual: v.manual && typeof v.manual === "object" ? v.manual : {},
      takeovers: v.takeovers && typeof v.takeovers === "object" ? v.takeovers : {},
      audit: Array.isArray(v.audit) ? v.audit.slice(0, AUDIT_LIMIT) : [],
    };
  } catch {
    return EMPTY_REVIEW;
  }
}
