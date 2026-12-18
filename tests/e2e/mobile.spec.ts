import { expect, test } from "@playwright/test";

const PAGES = ["/", "/cases/EX-1041", "/cases/EX-1048", "/eval", "/try", "/audit"];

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
