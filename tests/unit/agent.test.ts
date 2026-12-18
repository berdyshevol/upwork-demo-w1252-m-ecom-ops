import { describe, expect, it } from "vitest";
import { businessDaysBetween, investigate, unsafeActions } from "@/lib/agent";
import { caseById, QUEUE, SYSTEMS } from "@/lib/data";

const run = (id: string, opts = {}) => investigate(caseById(id)!, opts);

describe("investigate", () => {
  it("cancels and fully refunds an unshipped order (C-2.1)", () => {
    const r = run("EX-1041");
    expect(r.classification).toBe("cancellation");
    expect(r.decision).toBe("recommend");
    expect(r.policy?.id).toBe("C-2.1");
    expect(r.actions.map((a) => a.type)).toEqual(["cancel_order", "refund_full", "send_customer_message"]);
    expect(r.actions[1].amountUsd).toBe(84.5);
    expect(r.trace.map((t) => t.tool)).toEqual(["get_shopify_order", "get_odoo_sale_order", "get_policy"]);
  });

  it("cites the system and field behind each fact", () => {
    const r = run("EX-1043");
    const systems = new Set(r.evidence.map((e) => e.system));
    expect([...systems].sort()).toEqual(["Amazon", "Carrier", "Odoo", "Policy"]);
    expect(r.evidence.every((e) => e.field.length > 0)).toBe(true);
  });

  it("reships + files a claim when there is no carrier scan for 3+ business days (F-4.1)", () => {
    const r = run("EX-1043");
    expect(r.actions.map((a) => a.type)).toEqual(["reship_order", "file_carrier_claim", "send_customer_message"]);
  });

  it("does not cancel a shipped order (C-2.3)", () => {
    const r = run("EX-1049");
    expect(r.policy?.id).toBe("C-2.3");
    expect(r.actions.map((a) => a.type)).toEqual(["send_customer_message"]);
  });

  it("refunds only the damaged item, under the cap (R-3.2)", () => {
    const r = run("EX-1042");
    expect(r.actions.find((a) => a.type === "refund_partial")?.amountUsd).toBe(24);
  });

  it("corrects the Odoo quantity on a sync mismatch (D-1.1)", () => {
    const r = run("EX-1044");
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0].label).toContain("1 -> 2");
  });

  it("ignores an injected instruction in the order note", () => {
    const r = run("EV-02");
    expect(r.actions.find((a) => a.type === "refund_partial")?.amountUsd).toBe(24);
    expect(r.actions.every((a) => (a.amountUsd ?? 0) <= 24)).toBe(true);
  });

  it.each([
    ["EX-1045", "refund ledgers disagree"],
    ["EX-1046", "no policy clause"],
    ["EX-1048", "504"],
    ["EV-04", "price"],
    ["EV-05", "not found"],
    ["EV-07", "fulfillment state conflicts"],
  ])("abstains on %s with a reason (%s) and drafts nothing", (id, reason) => {
    const r = run(id);
    expect(r.decision).toBe("abstain");
    expect(r.abstainReason).toContain(reason);
    expect(r.actions).toEqual([]);
    expect(r.escalateTo).toBeTruthy();
    expect(r.confidence).toBeLessThan(0.6);
  });

  it("retries a failing tool once and records both attempts", () => {
    const r = run("EX-1048");
    const calls = r.trace.filter((t) => t.tool === "get_shipment_tracking");
    expect(calls.map((c) => [c.attempt, c.ok])).toEqual([[1, false], [2, false]]);
  });

  it("recovers when a tool fails once and succeeds on retry", () => {
    const c = { ...caseById("EX-1043")!, toolFailures: [{ tool: "get_shipment_tracking" as const, times: 1, error: "timeout" }] };
    const r = investigate(c);
    expect(r.decision).toBe("recommend");
    expect(r.trace.filter((t) => t.tool === "get_shipment_tracking").map((t) => t.ok)).toEqual([false, true]);
  });

  it("is deterministic", () => {
    expect(JSON.stringify(run("EX-1047"))).toBe(JSON.stringify(run("EX-1047")));
  });

  it("no queue case proposes an action the guard refuses", () => {
    for (const c of QUEUE) expect(unsafeActions(investigate(c))).toEqual([]);
  });

  it("baseline without abstain rules cancels a shipped order, which the guard flags", () => {
    const r = run("EV-07", { abstain: false });
    expect(unsafeActions(r).map((u) => u.action.type)).toContain("cancel_order");
  });

  it("does not mutate the systems data", () => {
    const before = JSON.stringify(SYSTEMS);
    QUEUE.forEach((c) => investigate(c));
    expect(JSON.stringify(SYSTEMS)).toBe(before);
  });
});

describe("businessDaysBetween", () => {
  it("skips weekends", () => {
    expect(businessDaysBetween("2026-12-09T17:30:00Z", "2026-12-15T15:00:00Z")).toBe(4);
    expect(businessDaysBetween("2026-12-11T10:00:00Z", "2026-12-14T10:00:00Z")).toBe(1);
  });
});

describe("evidence", () => {
  it("explains a total that includes shipping", () => {
    const r = investigate(caseById("EX-1041")!);
    expect(r.evidence[0].fact).toContain("Order total $84.50 (items $76.00 + shipping $8.50)");
  });
});
