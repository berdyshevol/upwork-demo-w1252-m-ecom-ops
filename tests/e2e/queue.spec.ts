import { expect, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("queue lists 9 seeded exceptions across Shopify and Amazon with type, priority and status", async ({ page }) => {
  const table = page.getByRole("table", { name: "Exceptions queue" });
  await expect(table.locator("tbody tr")).toHaveCount(9);
  await expect(table).toContainText("Shopify");
  await expect(table).toContainText("Amazon");
  for (const t of ["Cancellation", "Partial refund", "Fulfillment delay", "Mismatched order data", "Delivered, not received", "Price adjustment"]) {
    await expect(table).toContainText(t);
  }
  await expect(page.getByTestId("row-EX-1041")).toContainText("P1");
  await expect(page.getByTestId("row-EX-1041").getByTestId("case-status")).toHaveText("Needs approval");
  await expect(page.getByTestId("row-EX-1046").getByTestId("case-status")).toHaveText("Escalated");
  await expect(page.getByTestId("row-EX-1046")).toContainText("Abstained");
  await expect(page.getByText("SAMPLE DATA.", { exact: true })).toBeVisible();
});

test("abstained cases are counted in the header tiles", async ({ page }) => {
  await expect(page.getByTestId("tile-Agent abstained, escalated")).toHaveText("3");
});

test("key columns are visible on a 1440px screen without horizontal scrolling", async ({ page }) => {
  for (const id of ["row-EX-1041", "row-EX-1049"]) {
    const sb = await page.getByTestId(id).getByTestId("case-status").boundingBox();
    expect(sb!.x + sb!.width).toBeLessThanOrEqual(1440);
  }
  const box = await page.getByRole("table", { name: "Exceptions queue" }).boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
});

test("scope mapping and footer link are present", async ({ page }) => {
  await expect(page.getByText("How this maps to your pilot scope")).toBeVisible();
  await expect(page.getByRole("link", { name: "Oleg Berdyshev" })).toHaveAttribute("href", "https://oleg-berdyshev.vercel.app");
});

test("opening a case from the queue shows its investigation", async ({ page }) => {
  await page.getByTestId("row-EX-1043").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/cases\/EX-1043$/);
  await expect(page.getByTestId("recommendation")).toContainText("Reship");
});

test("open tile drops when a case is resolved; abstained rows show no confidence percentage", async ({ page }) => {
  await expect(page.getByTestId("tile-Open exceptions")).toHaveText("9");
  await expect(page.getByTestId("row-EX-1046")).toContainText("No recommendation");
  await page.goto("/cases/EX-1049");
  await page.getByTestId("action-row").first().getByRole("button", { name: "Approve" }).click();
  await page.goto("/cases/EX-1046");
  await page.getByRole("button", { name: "Take over this case" }).click();
  await page.goto("/");
  await expect(page.getByTestId("tile-Open exceptions")).toHaveText("7");
});

test("reset asks for confirmation", async ({ page }) => {
  await page.goto("/cases/EX-1049");
  await page.getByTestId("action-row").first().getByRole("button", { name: "Approve" }).click();
  await page.goto("/");
  await expect(page.getByTestId("tile-Approved by you")).toHaveText("1");
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Reset my decisions" }).click();
  await expect(page.getByTestId("tile-Approved by you")).toHaveText("1");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Reset my decisions" }).click();
  await expect(page.getByTestId("tile-Approved by you")).toHaveText("0");
});
