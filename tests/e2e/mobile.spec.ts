import { expect, test } from "./fixtures";

const PAGES = ["/", "/cases/EX-1041", "/cases/EX-1042", "/cases/EX-1048", "/eval", "/try", "/audit"];

for (const path of PAGES) {
  test(`@mobile-only ${path} does not overflow horizontally`, async ({ page }) => {
    await page.goto(path);
    if (path === "/eval") {
      await page.getByRole("button", { name: "Run evaluation" }).click();
      await expect(page.getByTestId("m-passed")).toHaveText("16/16", { timeout: 10_000 });
    }
    if (path.startsWith("/cases")) await expect(page.getByTestId("recommendation")).toBeVisible();
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(w).toBeLessThanOrEqual(390);
  });
}

test("@mobile-only queue shows cards and a case can be approved on a phone", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const cards = page.getByRole("list", { name: "Exceptions queue (cards)" });
  await expect(cards.getByRole("listitem")).toHaveCount(9);
  await cards.getByRole("link").first().click();
  await expect(page.getByTestId("recommendation")).toBeVisible();
  await page.getByTestId("action-row").first().getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("action-status").first()).toContainText("Approved by");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("@mobile-only live model review fits a phone screen", async ({ page }) => {
  const id = "6f1c2a7e-8d0b-4c1e-9a2b-3c4d5e6f7a8b";
  await page.route("**/api/review", (r) => r.fulfill({ json: { id } }));
  await page.route(`**/api/review/${id}`, (r) =>
    r.fulfill({
      json: {
        status: "done", parsed: true,
        review: {
          classification: "fulfillment_delay", decision: "recommend", confidence: 0.88,
          summary: "UPS label created 2026-12-09, no carrier scan since; promised by 2026-12-13.", recommendation: "Reship and open a lost-parcel claim.",
          evidence: [{ fact: "UPS 1Z9W41X80312345678 status label_created with no scan for four business days", step: 3 }],
          policyId: "F-4.1", actions: [{ type: "reship_order", label: "Reship walnut cutting board with a new label" }, { type: "refund_to_different_card", label: "Refund to a different card", amountUsd: 58 }],
        },
      },
    }),
  );
  await page.goto("/cases/EX-1043");
  await expect(page.getByTestId("live-decision")).toHaveText("Recommend");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
