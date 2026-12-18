import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
});

test("no policy covers it: agent abstains, drafts nothing, escalates with the reason", async ({ page }) => {
  await page.goto("/cases/EX-1046");
  await expect(page.getByTestId("decision")).toHaveText("Abstain");
  await expect(page.getByTestId("abstain-reason")).toContainText("no policy clause covers");
  await expect(page.getByText("Escalated to:")).toBeVisible();
  await expect(page.getByTestId("action-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Take over this case" }).click();
  await expect(page.getByTestId("case-status")).toHaveText("Taken over");
  await expect(page.getByTestId("audit-entry").first()).toContainText(/TAKEN OVER/i);
});

test("conflicting data: refund ledgers disagree, agent abstains", async ({ page }) => {
  await page.goto("/cases/EX-1045");
  await expect(page.getByTestId("decision")).toHaveText("Abstain");
  await expect(page.getByTestId("abstain-reason")).toContainText("refund ledgers disagree");
  await expect(page.getByTestId("abstain-reason")).toContainText("$34.00");
  await expect(page.getByTestId("abstain-reason")).toContainText("$68.00");
});

test("tool error: carrier API fails, is retried once, then the agent abstains instead of guessing", async ({ page }) => {
  await page.goto("/cases/EX-1048");
  await expect(page.getByTestId("decision")).toHaveText("Abstain");
  const failing = page.getByTestId("trace-step").filter({ hasText: "get_shipment_tracking" });
  await expect(failing).toHaveCount(2);
  await expect(failing.nth(0)).toContainText("ERROR");
  await expect(failing.nth(1)).toContainText("retry 1");
  await expect(page.getByTestId("abstain-reason")).toContainText("504");
});
