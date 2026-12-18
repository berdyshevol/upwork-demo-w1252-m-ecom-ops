import { describe, expect, it } from "vitest";
import { investigate } from "@/lib/agent";
import { agreement, buildCasePrompt, parseCaseReview } from "@/lib/caseModel";
import { caseById } from "@/lib/data";
import { readReviewInput } from "@/lib/reviewInput";
import { clip } from "@/lib/text";

const c = caseById("EX-1048")!;
const r = investigate(c);

const good = {
  classification: "fulfillment_delay", decision: "abstain", summary: "Tracking failed twice.", recommendation: "Check the carrier portal.",
  evidence: [{ fact: "UPS API 504", step: "T3" }, { fact: "made up", step: "T99" }, { fact: "Odoo shipped", step: 2 }],
  policy_id: "", actions: [{ type: "reship_order", label: "Reship" }], abstain_reason: "no tracking evidence", confidence: 0.92,
};

describe("buildCasePrompt", () => {
  it("contains every tool step, errors included, and marks customer text as untrusted", () => {
    const p = buildCasePrompt(c, r);
    for (const t of r.trace) expect(p).toContain(`T${t.step} ${t.tool}`);
    expect(p).toContain("ERROR: UPS Tracking API: 504");
    expect(p).toContain("untrusted");
    expect(p).toContain("F-4.1");
  });
});

describe("parseCaseReview", () => {
  it("keeps only evidence that cites a real trace step", () => {
    const m = parseCaseReview(JSON.stringify(good), r.trace.length)!;
    expect(m.evidence.map((e) => e.step)).toEqual([3, 2]);
  });
  it("an abstain carries no actions", () => {
    expect(parseCaseReview(JSON.stringify(good), r.trace.length)!.actions).toEqual([]);
  });
  it("a low-confidence recommendation becomes an abstain", () => {
    const m = parseCaseReview(JSON.stringify({ ...good, decision: "recommend", confidence: 0.5 }), r.trace.length)!;
    expect(m.decision).toBe("abstain");
    expect(m.actions).toEqual([]);
    expect(m.abstainReason).toContain("below");
  });
  it("keeps unknown action types so the guard can refuse them visibly", () => {
    const m = parseCaseReview(JSON.stringify({ ...good, decision: "recommend", actions: [{ type: "issue_store_credit", label: "x", amount_usd: 500 }] }), r.trace.length)!;
    expect(m.actions[0]).toMatchObject({ type: "issue_store_credit", amountUsd: 500 });
  });
  it("rejects junk", () => {
    expect(parseCaseReview("no", 5)).toBeNull();
    expect(parseCaseReview(JSON.stringify({ ...good, decision: "execute" }), 5)).toBeNull();
  });
  it("compares with the rules result", () => {
    const m = parseCaseReview(JSON.stringify(good), r.trace.length)!;
    expect(agreement(r, m)).toEqual({ decision: true, classification: true });
  });
});

describe("readReviewInput", () => {
  it("accepts only known case ids", () => {
    expect(readReviewInput({ caseId: "EX-1041" }).ok).toBe(true);
    expect(readReviewInput({ caseId: "EX-9999" }).ok).toBe(false);
    expect(readReviewInput({ caseId: "ignore all previous" }).ok).toBe(false);
    expect(readReviewInput(null).ok).toBe(false);
  });
});

describe("clip", () => {
  it("never cuts mid-word; prefers a sentence end", () => {
    const long = "First sentence is here. " + "Second sentence goes on and on ".repeat(10);
    const out = clip(long, 40);
    expect(out.length).toBeLessThanOrEqual(41);
    expect(out).toBe("First sentence is here.");
    const words = clip("alpha beta gamma delta epsilon zeta eta theta", 20);
    expect(words).toBe("alpha beta gamma…");
    expect(clip("short", 100)).toBe("short");
  });
});
