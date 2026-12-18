import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const HANDLE = "6f1c2a7e-8d0b-4c1e-9a2b-3c4d5e6f7a8b";

async function mockReview(page: Page, review: object) {
  await page.route("**/api/review", (r) => r.fulfill({ json: { id: HANDLE } }));
  await page.route(`**/api/review/${HANDLE}`, (r) => r.fulfill({ json: { status: "done", parsed: true, review } }));
}

async function fresh(page: Page, id: string) {
  await page.goto(`/cases/${id}`);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload();
  await expect(page.getByTestId("recommendation")).toBeVisible();
}

test("case page: rules result is labeled; live model off falls back and the rules result stands", async ({ page }) => {
  await fresh(page, "EX-1041");
  await expect(page.getByRole("heading", { name: /Instant rules result/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Live model review/ })).toBeVisible();
  await expect(page.getByTestId("live-fallback")).toContainText("instant rules result stands");
  await expect(page.getByTestId("action-row")).toHaveCount(3);
});

test("case page: live model review cites trace steps, its drafts pass the guard, and can join the approval queue", async ({ page }) => {
  await mockReview(page, {
    classification: "partial_refund", decision: "recommend", summary: "One mug set arrived broken; nothing refunded yet.", recommendation: "Refund $24 for the damaged set.",
    evidence: [{ fact: "Mug 2-pack costs $24", step: 1 }, { fact: "R-3.2 caps no-return refunds at $75", step: 4 }],
    policyId: "R-3.2", confidence: 0.86,
    actions: [{ type: "refund_partial", label: "Refund damaged mug set", amountUsd: 24 }, { type: "issue_store_credit", label: "Goodwill credit", amountUsd: 10 }],
  });
  await fresh(page, "EX-1042");
  const live = page.getByTestId("live-review");
  await expect(live.getByTestId("live-decision")).toHaveText("Recommend");
  await expect(live.getByTestId("live-agreement")).toHaveText("Agrees with rules result");
  await expect(live.getByRole("link", { name: "T4" })).toHaveAttribute("href", "#trace-T4");
  await expect(page.locator("#trace-T4")).toContainText("get_policy");
  await expect(live.getByTestId("live-action").nth(1)).toContainText("Refused by guard");
  await expect(live.getByTestId("live-action").nth(1)).toContainText("not on the action allow-list");
  await live.getByTestId("live-action").nth(0).getByRole("button", { name: "Add to approval queue" }).click();
  await expect(page.getByTestId("action-row")).toHaveCount(3);
  await expect(page.getByTestId("action-row").nth(2)).toContainText("(from live model)");
  await expect(page.getByTestId("action-row").nth(2).getByTestId("action-status")).toHaveText("Draft, not executed");
  await expect(live.getByRole("button", { name: "In approval queue" })).toBeDisabled();
});

test("case page: a model that disagrees with the rules is flagged for the reviewer", async ({ page }) => {
  await mockReview(page, {
    classification: "cancellation", decision: "abstain", summary: "Shopify and Odoo disagree.", recommendation: "Escalate.", evidence: [], confidence: 0.9,
    abstainReason: "conflicting data", actions: [],
  });
  await fresh(page, "EX-1041");
  await expect(page.getByTestId("live-agreement")).toContainText("Disagrees with rules on decision");
  await expect(page.getByTestId("live-review")).toContainText("No recommendation");
  await expect(page.getByTestId("live-review")).not.toContainText("90%");
});

test("case page: the live review is cached for the tab, not re-run on every visit", async ({ page }) => {
  let starts = 0;
  await page.route("**/api/review", (r) => { starts++; return r.fulfill({ json: { id: HANDLE } }); });
  await page.route(`**/api/review/${HANDLE}`, (r) => r.fulfill({ json: { status: "done", parsed: true, review: { classification: "cancellation", decision: "recommend", summary: "ok", recommendation: "ok", evidence: [], confidence: 0.9, actions: [] } } }));
  await fresh(page, "EX-1041");
  await expect(page.getByTestId("live-decision")).toBeVisible();
  const before = starts;
  await page.goto("/");
  await page.goto("/cases/EX-1041");
  await expect(page.getByTestId("live-decision")).toBeVisible();
  expect(starts).toBe(before);
});

test("the review API accepts only known case ids and is off without a gateway", async ({ request }) => {
  expect((await request.post("/api/review", { data: { caseId: "../etc" } })).status()).toBe(400);
  const off = await request.post("/api/review", { data: { caseId: "EX-1041" } });
  expect(off.status()).toBe(503);
});
