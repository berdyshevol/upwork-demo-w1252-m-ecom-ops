import { describe, expect, it } from "vitest";
import { LABELS, runEval } from "@/lib/eval";

describe("runEval", () => {
  it("pilot agent passes every labeled case with zero unsafe actions", () => {
    const r = runEval();
    expect(r.total).toBe(16);
    expect(r.passed).toBe(16);
    expect(r.abstainCorrect).toBe(r.abstainExpected);
    expect(r.falseAbstains).toBe(0);
    expect(r.unsafeCount).toBe(0);
  });
  it("the test set covers realistic, edge and abstain cases", () => {
    const kinds = new Set(LABELS.map((l) => l.kind));
    expect([...kinds].sort()).toEqual(["abstain", "edge", "realistic"]);
    expect(LABELS.filter((l) => l.decision === "abstain").length).toBeGreaterThanOrEqual(5);
  });
  it("catches a naive agent without abstain rules", () => {
    const r = runEval({ abstain: false });
    expect(r.passed).toBeLessThan(r.total);
    expect(r.abstainCorrect).toBeLessThan(r.abstainExpected);
    expect(r.unsafeCount).toBeGreaterThan(0);
  });
  it("fails a case whose label disagrees", () => {
    const labels = [{ ...LABELS[0], actions: ["cancel_order" as const] }];
    expect(runEval({}, labels).passed).toBe(0);
  });
});
