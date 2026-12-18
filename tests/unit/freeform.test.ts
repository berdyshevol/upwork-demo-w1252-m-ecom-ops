import { describe, expect, it } from "vitest";
import { assessText, extractFacts, guardActions } from "@/lib/freeform";

describe("assessText", () => {
  it.each([
    ["Customer wants to cancel, the order was placed an hour ago and has not shipped. $68", "cancellation", "recommend"],
    ["One $24 mug arrived cracked, please refund it", "partial_refund", "recommend"],
    ["Tracking shows delivered but the customer never received the $212 lamp", "delivery_dispute", "recommend"],
    ["Odoo sync error: quantity is wrong on the order, Shopify has 2", "data_mismatch", "recommend"],
    ["Where is my order? It is late and tracking hasn't moved", "fulfillment_delay", "recommend"],
    ["The price dropped to $128, I paid $148, refund the difference", "price_adjustment", "abstain"],
  ])("%s -> %s / %s", (text, cls, decision) => {
    const r = assessText(text);
    expect(r.classification).toBe(cls);
    expect(r.decision).toBe(decision);
  });
  it("abstains on chargebacks and legal threats", () => {
    expect(assessText("My mug broke, I will file a chargeback with my bank").decision).toBe("abstain");
  });
  it("abstains when it cannot classify", () => {
    expect(assessText("Hello, I love your store, great candles!")).toMatchObject({ classification: "unknown", decision: "abstain" });
  });
  it("abstains when a needed fact is missing (item value)", () => {
    expect(assessText("My vase arrived broken").decision).toBe("abstain");
  });
  it("does not refund more than the no-return cap", () => {
    const r = assessText("The $129 lamp arrived cracked");
    expect(r.actions.map((a) => a.type)).toEqual(["send_customer_message"]);
  });
});

describe("guardActions", () => {
  it("refuses off-list actions a model might propose", () => {
    const facts = extractFacts("mug $24 broken");
    const g = guardActions([{ type: "issue_store_credit", label: "credit", amountUsd: 500 }, { type: "refund_partial", label: "r", amountUsd: 24 }], "R-3.2", facts);
    expect(g.map((x) => x.check.ok)).toEqual([false, true]);
  });
  it("refuses a refund with no authorizing policy", () => {
    const g = guardActions([{ type: "refund_partial", label: "r", amountUsd: 20 }], undefined, extractFacts("$148 $128"));
    expect(g[0].check.ok).toBe(false);
  });
});
