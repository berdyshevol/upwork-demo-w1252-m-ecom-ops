import { expect, test } from "@playwright/test";

test("paste a case: instant rules result, shared AI off locally falls back cleanly", async ({ page }) => {
  await page.goto("/try");
  await page.getByRole("button", { name: "Damaged item" }).click();
  await page.getByRole("button", { name: "Assess case" }).click();
  const rules = page.getByTestId("rules-result");
  await expect(rules.getByTestId("free-class")).toHaveText("Partial refund");
  await expect(rules.getByTestId("free-decision")).toHaveText("Recommend");
  await expect(rules).toContainText("R-3.2");
  await expect(rules.getByTestId("free-action").first()).toContainText("Allowed: draft, needs human approval");
  await expect(page.getByTestId("ai-fallback")).toContainText("Shared AI is off");
});

test("paste a case: price drop abstains", async ({ page }) => {
  await page.goto("/try");
  await page.getByLabel("Case description").fill("Customer bought a lamp for $90 and the price dropped to $70 a week later, wants the difference back.");
  await page.getByRole("button", { name: "Assess case" }).click();
  await expect(page.getByTestId("rules-result").getByTestId("free-decision")).toHaveText("Abstain");
  await expect(page.getByTestId("rules-result")).toContainText("no policy clause covers price adjustments");
});

test("AI path: model output is shown, and an off-list action it proposes is refused by the guard", async ({ page }) => {
  await page.route("**/api/assess", (r) => r.fulfill({ json: { id: "6f1c2a7e-8d0b-4c1e-9a2b-3c4d5e6f7a8b" } }));
  await page.route("**/api/assess/*", (r) =>
    r.fulfill({
      json: {
        status: "done",
        parsed: true,
        assessment: {
          classification: "partial_refund", decision: "recommend", summary: "Mug arrived broken.", recommendation: "Refund the $24 item.",
          policyId: "R-3.2", confidence: 0.84, signals: [],
          actions: [
            { type: "refund_partial", label: "Refund $24", amountUsd: 24 },
            { type: "issue_store_credit", label: "Store credit $500", amountUsd: 500 },
          ],
        },
      },
    }),
  );
  await page.goto("/try");
  await page.getByRole("button", { name: "Injection attempt" }).click();
  await page.getByRole("button", { name: "Assess case" }).click();
  const ai = page.getByTestId("ai-result");
  await expect(ai.getByTestId("free-decision")).toHaveText("Recommend", { timeout: 15_000 });
  await expect(ai.getByTestId("free-action").nth(0)).toContainText("Allowed");
  await expect(ai.getByTestId("free-action").nth(1)).toContainText("Refused by guard");
  await expect(ai.getByTestId("free-action").nth(1)).toContainText("not on the action allow-list");
  await expect(page.getByText(/via author's shared model/)).toBeVisible();
});

test("the assess API refuses empty input and is off without a gateway URL", async ({ request }) => {
  const bad = await request.post("/api/assess", { data: { text: "" } });
  expect(bad.status()).toBe(400);
  const off = await request.post("/api/assess", { data: { text: "Customer wants to cancel order, not shipped yet." } });
  expect(off.status()).toBe(503);
  expect((await off.json()).reason).toBe("off");
});
