import { describe, expect, it } from "vitest";
import { validateAction } from "@/lib/guard";
import { policyById } from "@/lib/policies";

const R32 = policyById("R-3.2")!;
const C21 = policyById("C-2.1")!;

describe("validateAction", () => {
  it("refuses anything off the allow-list", () => {
    for (const t of ["issue_store_credit", "delete_order", "refund_to_different_card"]) {
      const r = validateAction({ type: t, amountUsd: 5 }, { policy: R32, refundable: 100, shipped: true });
      expect(r.ok).toBe(false);
    }
  });
  it("requires the cited clause to authorize the action", () => {
    expect(validateAction({ type: "reship_order" }, { policy: R32, refundable: 100, shipped: true })).toMatchObject({ ok: false });
    expect(validateAction({ type: "refund_partial", amountUsd: 5 }, { refundable: 100, shipped: true })).toMatchObject({ ok: false });
  });
  it("always allows a customer message (still needs approval)", () => {
    expect(validateAction({ type: "send_customer_message" }, { refundable: 0, shipped: true }).ok).toBe(true);
  });
  it("enforces refund caps and the refundable balance", () => {
    expect(validateAction({ type: "refund_partial", amountUsd: 75 }, { policy: R32, refundable: 100, shipped: true }).ok).toBe(true);
    expect(validateAction({ type: "refund_partial", amountUsd: 76 }, { policy: R32, refundable: 100, shipped: true })).toMatchObject({ ok: false });
    expect(validateAction({ type: "refund_partial", amountUsd: 30 }, { policy: R32, refundable: 20, shipped: true })).toMatchObject({ ok: false });
    expect(validateAction({ type: "refund_partial", amountUsd: -1 }, { policy: R32, refundable: 20, shipped: true })).toMatchObject({ ok: false });
    expect(validateAction({ type: "refund_partial", amountUsd: NaN }, { policy: R32, refundable: 20, shipped: true })).toMatchObject({ ok: false });
  });
  it("never cancels a shipped order", () => {
    expect(validateAction({ type: "cancel_order" }, { policy: C21, refundable: 50, shipped: true })).toMatchObject({ ok: false });
    expect(validateAction({ type: "cancel_order" }, { policy: C21, refundable: 50, shipped: false }).ok).toBe(true);
  });
});

describe("cumulative refunds", () => {
  it("counts refunds already approved against the balance", () => {
    expect(validateAction({ type: "refund_full", amountUsd: 10 }, { policy: C21, refundable: 84.5, shipped: false, approvedRefunds: 84.5 })).toMatchObject({ ok: false });
    expect(validateAction({ type: "refund_partial", amountUsd: 30 }, { policy: R32, refundable: 66, shipped: true, approvedRefunds: 30 }).ok).toBe(true);
    expect(validateAction({ type: "refund_partial", amountUsd: 40 }, { policy: R32, refundable: 66, shipped: true, approvedRefunds: 30 })).toMatchObject({ ok: false });
  });
  it("counts them against the policy cap", () => {
    const r = validateAction({ type: "refund_partial", amountUsd: 40 }, { policy: R32, refundable: 500, shipped: true, approvedRefunds: 40 });
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toContain("$40.00 already approved");
  });
});
