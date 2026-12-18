import { describe, expect, it } from "vitest";
import { investigate } from "@/lib/agent";
import { caseById } from "@/lib/data";
import { actionsFor, approve, caseStatus, edit, EMPTY_REVIEW, parseReviewState, proposeManual, reject, takeOver } from "@/lib/review";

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
