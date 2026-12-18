import { describe, expect, it } from "vitest";
import { investigate } from "@/lib/agent";
import { caseById } from "@/lib/data";
import { actionsFor, approve, approvedRefunds, caseStatus, edit, EMPTY_REVIEW, parseReviewState, proposeManual, reject, takeOver } from "@/lib/review";

const NOW = "2026-12-15T15:00:00Z";
const r1042 = investigate(caseById("EX-1042")!);
const refund = r1042.actions.find((a) => a.type === "refund_partial")!;

describe("review", () => {
  it("starts with every draft pending", () => {
    expect(caseStatus(EMPTY_REVIEW, r1042)).toBe("Needs approval");
  });
  it("approve records who approved and logs the simulated call", () => {
    const { state, result } = approve(EMPTY_REVIEW, r1042, refund, NOW);
    expect(result.ok).toBe(true);
    expect(state.decisions[refund.key]).toMatchObject({ status: "approved", by: "J. Rivera (ops reviewer)", amountUsd: 24 });
    expect(state.audit[0]).toMatchObject({ outcome: "approved", caseId: "EX-1042" });
    expect(state.audit[0].detail).toContain("refundCreate");
  });
  it("cannot decide the same action twice", () => {
    const s1 = approve(EMPTY_REVIEW, r1042, refund, NOW).state;
    expect(reject(s1, r1042, refund, NOW).result.ok).toBe(false);
  });
  it("requires a reviewer name", () => {
    const s = { ...EMPTY_REVIEW, reviewer: "  " };
    expect(approve(s, r1042, refund, NOW).result.ok).toBe(false);
  });
  it("edit over the cap is refused and logged; valid edit is applied", () => {
    const bad = edit(EMPTY_REVIEW, r1042, refund, { amountUsd: 80 }, NOW);
    expect(bad.result.ok).toBe(false);
    expect(bad.state.audit[0].outcome).toBe("refused");
    expect(bad.state.edits).toEqual({});
    const good = edit(EMPTY_REVIEW, r1042, refund, { amountUsd: 12 }, NOW);
    expect(actionsFor(good.state, r1042).find((a) => a.key === refund.key)?.amountUsd).toBe(12);
  });
  it("manual off-list actions are refused; allowed ones become drafts", () => {
    const bad = proposeManual(EMPTY_REVIEW, r1042, "issue_store_credit", 10, NOW);
    expect(bad.result.ok).toBe(false);
    expect(bad.state.manual).toEqual({});
    const ok = proposeManual(EMPTY_REVIEW, r1042, "send_customer_message", undefined, NOW);
    expect(ok.result.ok).toBe(true);
    expect(actionsFor(ok.state, r1042)).toHaveLength(3);
    expect(caseStatus(ok.state, r1042)).toBe("Needs approval");
  });
  it("case is approved only when every draft is approved", () => {
    let s = EMPTY_REVIEW;
    for (const a of r1042.actions) s = approve(s, r1042, a, NOW).state;
    expect(caseStatus(s, r1042)).toBe("Approved");
    const mixed = reject(approve(EMPTY_REVIEW, r1042, r1042.actions[0], NOW).state, r1042, r1042.actions[1], NOW).state;
    expect(caseStatus(mixed, r1042)).toBe("Reviewed");
  });
  it("abstained cases are escalated until taken over", () => {
    const r = investigate(caseById("EX-1046")!);
    expect(caseStatus(EMPTY_REVIEW, r)).toBe("Escalated");
    expect(caseStatus(takeOver(EMPTY_REVIEW, r, NOW).state, r)).toBe("Taken over");
  });
  it("parses corrupt storage to the empty state", () => {
    expect(parseReviewState("{not json")).toEqual(EMPTY_REVIEW);
    expect(parseReviewState(null)).toEqual(EMPTY_REVIEW);
    expect(parseReviewState(JSON.stringify({ audit: "x", decisions: 3 })).audit).toEqual([]);
  });
});

describe("cumulative refunds in review", () => {
  const r1041 = investigate(caseById("EX-1041")!);
  const full = r1041.actions.find((a) => a.type === "refund_full")!;

  it("a second refund cannot be proposed past the order total once the first is approved", () => {
    const s1 = approve(EMPTY_REVIEW, r1041, full, NOW).state;
    const out = proposeManual(s1, r1041, "refund_full", 10, NOW);
    expect(out.result.ok).toBe(false);
    expect(out.state.audit[0].outcome).toBe("refused");
  });

  it("a second draft approved after the first is re-checked against the running total", () => {
    let s = proposeManual(EMPTY_REVIEW, r1041, "refund_full", 50, NOW).state;
    const manual = s.manual["EX-1041"][0];
    s = approve(s, r1041, manual, NOW).state;
    expect(approvedRefunds(s, r1041)).toBe(50);
    const second = approve(s, r1041, full, NOW);
    expect(second.result.ok).toBe(false);
    expect(second.state.decisions[full.key]).toBeUndefined();
  });

  it("an edit cannot push the running total past the balance", () => {
    let s = proposeManual(EMPTY_REVIEW, r1042, "refund_partial", 24, NOW).state;
    s = approve(s, r1042, refund, NOW).state;
    const manual = s.manual["EX-1042"][0];
    expect(edit(s, r1042, manual, { amountUsd: 50 }, NOW).result.ok).toBe(false);
    expect(edit(s, r1042, manual, { amountUsd: 20 }, NOW).result.ok).toBe(true);
  });

  it("edited amount updates the action title and the audit entry", () => {
    const out = edit(EMPTY_REVIEW, r1042, refund, { amountUsd: 12 }, NOW);
    const a = actionsFor(out.state, r1042).find((x) => x.key === refund.key)!;
    expect(a.label).toContain("$12.00");
    expect(a.label).not.toContain("$24.00");
    expect(out.state.audit[0].action).toContain("$12.00");
    expect(out.state.audit[0].detail).toBe("Amount changed from $24.00 to $12.00");
  });

  it("a live-model draft joins the queue as a draft, labeled as from the model", () => {
    const out = proposeManual(EMPTY_REVIEW, r1042, "refund_partial", 24, NOW, { label: "Refund damaged mug", source: "model" });
    const a = out.state.manual["EX-1042"][0];
    expect(a.label).toContain("(from live model)");
    expect(out.state.decisions[a.key]).toBeUndefined();
  });
});
