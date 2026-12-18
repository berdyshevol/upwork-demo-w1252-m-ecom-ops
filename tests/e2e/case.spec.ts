import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, id: string) {
  await page.goto(`/cases/${id}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("recommendation")).toBeVisible();
}

function row(page: Page, text: string) {
  return page.getByTestId("action-row").filter({ hasText: text });
}

test("case view shows the tool-call trace, classification, summary, evidence, policy, recommendation and confidence", async ({ page }) => {
  await open(page, "EX-1041");
  const steps = page.getByTestId("trace-step");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText('get_shopify_order(name: "#NW-48211")');
  await expect(steps.nth(1)).toContainText("get_odoo_sale_order");
  await expect(steps.nth(2)).toContainText('get_policy(topic: "cancellation")');
  await steps.nth(0).getByText("Shopify result").click();
  await expect(steps.nth(0)).toContainText('"fulfillmentStatus": "unfulfilled"');
  await expect(page.getByTestId("decision")).toHaveText("Recommend");
  await expect(page.getByTestId("summary")).toContainText("has not shipped");
  const ev = page.getByRole("list", { name: "Evidence" });
  await expect(ev).toContainText("Shopify");
  await expect(ev).toContainText("Odoo");
  await expect(ev).toContainText("order.displayFulfillmentStatus");
  await expect(page.getByTestId("policy")).toContainText("C-2.1");
  await expect(page.getByLabel(/Confidence \d+%/).first()).toBeVisible();
  await expect(page.getByTestId("action-row")).toHaveCount(3);
  await expect(page.getByTestId("action-status")).toHaveText(["Draft, not executed", "Draft, not executed", "Draft, not executed"]);
});

test("carrier data is fetched for a delayed Amazon order", async ({ page }) => {
  await open(page, "EX-1043");
  await expect(page.getByTestId("trace-step").filter({ hasText: "get_amazon_order" })).toHaveCount(1);
  await expect(page.getByTestId("trace-step").filter({ hasText: "get_shipment_tracking" })).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Evidence" })).toContainText("business days since label");
  await expect(page.getByTestId("policy")).toContainText("F-4.1");
});

test("approve executes (simulated) only after approval, and is written to the audit log", async ({ page }) => {
  await open(page, "EX-1041");
  const refund = row(page, "Refund $84.50");
  await refund.getByRole("button", { name: "Approve" }).click();
  await expect(refund.getByTestId("action-status")).toHaveText("Approved by J. Rivera (ops reviewer), executed (simulated)");
  await expect(page.getByTestId("audit-entry").first()).toContainText(/APPROVED/i);
  await expect(page.getByTestId("audit-entry").first()).toContainText("would call Shopify Admin API: refundCreate");
  // other actions are still drafts
  await expect(row(page, "Cancel #NW-48211").getByTestId("action-status")).toHaveText("Draft, not executed");
  // persists in this browser
  await page.reload();
  await expect(row(page, "Refund $84.50").getByTestId("action-status")).toContainText("Approved by");
  await page.goto("/audit");
  await expect(page.getByTestId("audit-row")).toHaveCount(1);
  await expect(page.getByTestId("audit-row")).toContainText("EX-1041");
});

test("reject leaves nothing executed and is logged", async ({ page }) => {
  await open(page, "EX-1047");
  const claim = page.getByTestId("action-row").first();
  await claim.getByRole("button", { name: "Reject" }).click();
  await expect(claim.getByTestId("action-status")).toHaveText("Rejected by J. Rivera (ops reviewer)");
  await expect(page.getByTestId("audit-entry").first()).toContainText(/REJECTED/i);
});

test("edit re-checks the guard; the title and audit log show the new amount", async ({ page }) => {
  await open(page, "EX-1042");
  const refund = row(page, "refund_partial");
  await expect(refund).toContainText("Refund $24.00 for 1 x Stoneware mug");
  await refund.getByRole("button", { name: "Edit" }).click();
  await refund.getByLabel("Edit amount").fill("90");
  await refund.getByRole("button", { name: "Save edit" }).click();
  await expect(refund.locator("p[role=alert]")).toContainText("exceeds");
  await refund.getByLabel("Edit amount").fill("20");
  await refund.getByRole("button", { name: "Save edit" }).click();
  await expect(refund).toContainText("Refund $20.00 for 1 x Stoneware mug");
  await expect(refund).not.toContainText("$24.00");
  await refund.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("audit-entry").first()).toContainText("Refund $20.00");
  await expect(page.getByTestId("audit-entry").first()).toContainText("amount $20.00");
  await expect(page.getByTestId("audit-entry").nth(1)).toContainText(/edited/i);
  await expect(page.getByTestId("audit-entry").nth(1)).toContainText("from $24.00 to $20.00");
  await expect(page.getByTestId("audit-entry").nth(2)).toContainText(/refused/i);
});

test("refunds already approved count against the balance: a second refund cannot exceed the order total", async ({ page }) => {
  await open(page, "EX-1041");
  await row(page, "refund_full").getByRole("button", { name: "Approve" }).click();
  await expect(row(page, "refund_full").getByTestId("action-status")).toContainText("Approved by");
  await page.getByLabel("Action type").selectOption("refund_full");
  await page.getByLabel("Amount", { exact: true }).fill("10");
  await page.getByRole("button", { name: "Propose" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("plus $84.50 already approved");
  await expect(page.getByTestId("action-row")).toHaveCount(3);
});

test("two refunds within the balance are fine, a third that would exceed it is refused on approve and on edit", async ({ page }) => {
  await open(page, "EX-1042");
  // a second $24 refund draft (e.g. the other mug set): 24 + 24 = 48 <= 66 balance, <= $75 cap
  await page.getByLabel("Action type").selectOption("refund_partial");
  await page.getByLabel("Amount", { exact: true }).fill("24");
  await page.getByRole("button", { name: "Propose" }).click();
  await expect(page.getByTestId("action-row")).toHaveCount(3);
  await row(page, "Refund $24.00 for").getByRole("button", { name: "Approve" }).click();
  const manual = row(page, "added by reviewer");
  await manual.getByRole("button", { name: "Edit" }).click();
  await manual.getByLabel("Edit amount").fill("50");
  await manual.getByRole("button", { name: "Save edit" }).click();
  await expect(manual.locator("p[role=alert]")).toContainText("plus $24.00 already approved");
  await manual.getByLabel("Edit amount").fill("24");
  await manual.getByRole("button", { name: "Save edit" }).click();
  await manual.getByRole("button", { name: "Approve" }).click();
  await expect(manual.getByTestId("action-status")).toContainText("Approved by");
  await page.getByLabel("Action type").selectOption("refund_partial");
  await page.getByLabel("Amount", { exact: true }).fill("24");
  await page.getByRole("button", { name: "Propose" }).click();
  await expect(page.locator("p[role=alert]").last()).toContainText("plus $48.00 already approved");
});

test("order total shows items plus shipping", async ({ page }) => {
  await open(page, "EX-1041");
  await expect(page.getByRole("list", { name: "Evidence" })).toContainText("Order total $84.50 (items $76.00 + shipping $8.50)");
  await expect(row(page, "refund_full")).toContainText("(items + shipping)");
});

test("an action off the allow-list is refused and logged", async ({ page }) => {
  await open(page, "EX-1042");
  await page.getByLabel("Action type").selectOption("issue_store_credit");
  await page.getByLabel("Amount", { exact: true }).fill("50");
  await page.getByRole("button", { name: "Propose" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("not on the action allow-list");
  await expect(page.getByTestId("action-row")).toHaveCount(2);
  await expect(page.getByTestId("audit-entry").first()).toContainText(/REFUSED/i);
  // an allow-listed action not authorized by the cited policy is refused too
  await page.getByLabel("Action type").selectOption("cancel_order");
  await page.getByRole("button", { name: "Propose" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("does not authorize");
});

test("approval needs a named reviewer", async ({ page }) => {
  await open(page, "EX-1044");
  await page.getByLabel("Reviewer name").fill("");
  await page.getByTestId("action-row").first().getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("action-row").first().getByRole("alert")).toContainText("reviewer");
  await expect(page.getByTestId("action-status").first()).toHaveText("Draft, not executed");
  await page.getByLabel("Reviewer name").fill("Sam Ortiz");
  await page.getByTestId("action-row").first().getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("action-status").first()).toContainText("Approved by Sam Ortiz");
});

test("approving every draft marks the case approved in the queue", async ({ page }) => {
  await open(page, "EX-1049");
  await page.getByTestId("action-row").first().getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("case-status")).toHaveText("Approved");
  await page.goto("/");
  await expect(page.getByTestId("row-EX-1049").getByTestId("case-status")).toHaveText("Approved");
});
