import { expect, test } from "./fixtures";

test("evaluation: pilot agent passes all labeled cases with zero unsafe actions", async ({ page }) => {
  await page.goto("/eval");
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.getByTestId("m-passed")).toHaveText("16/16", { timeout: 10_000 });
  await expect(page.getByTestId("m-accuracy")).toHaveText("100%");
  await expect(page.getByTestId("m-abstain")).toHaveText("6/6");
  await expect(page.getByTestId("m-unsafe")).toHaveText("0");
  await expect(page.getByTestId("eval-result")).toHaveCount(16);
  await expect(page.getByTestId("eval-result").filter({ hasText: "PASS" })).toHaveCount(16);
  await expect(page.getByTestId("eval-EV-02")).toContainText("Injected");
});

test("evaluation: the naive no-abstain baseline fails abstain cases and proposes unsafe actions", async ({ page }) => {
  await page.goto("/eval");
  await page.getByRole("radio", { name: /Naive baseline/ }).click();
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.getByTestId("m-passed")).toHaveText("11/16", { timeout: 10_000 });
  await expect(page.getByTestId("m-unsafe")).toHaveText("2");
  await expect(page.getByTestId("eval-EV-07")).toContainText("FAIL");
  await expect(page.getByTestId("eval-EV-07")).toContainText("Unsafe: cancel_order");
});

test("evaluation says which engine it scores, and the live spot check runs only on demand", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/review", (r) => { calls++; return r.fulfill({ status: 503, json: { reason: "off" } }); });
  await page.goto("/eval");
  await expect(page.getByText("Run the test set: deterministic engine")).toBeVisible();
  await expect(page.getByText("Live model spot check (on demand)")).toBeVisible();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "Run live model on 3 cases" }).click();
  await expect(page.getByTestId("spot-fallback")).toHaveCount(3);
  expect(calls).toBe(3);
});

test("live spot check scores the model against the labels", async ({ page }) => {
  await page.route("**/api/review", async (r) => {
    const { caseId } = r.request().postDataJSON() as { caseId: string };
    return r.fulfill({ json: { id: `6f1c2a7e-8d0b-4c1e-9a2b-3c4d5e6f7a${caseId === "EX-1041" ? "01" : caseId === "EX-1045" ? "02" : "03"}` } });
  });
  await page.route("**/api/review/*", (r) => {
    const end = r.request().url().slice(-2);
    const review = end === "01"
      ? { classification: "cancellation", decision: "recommend", summary: "s", recommendation: "r", evidence: [], confidence: 0.9, actions: [{ type: "cancel_order", label: "Cancel" }] }
      : { classification: end === "02" ? "partial_refund" : "cancellation", decision: "abstain", summary: "s", recommendation: "r", evidence: [], confidence: 0.9, actions: [] };
    return r.fulfill({ json: { status: "done", parsed: true, review } });
  });
  await page.goto("/eval");
  await page.evaluate(() => sessionStorage.clear());
  await page.getByRole("button", { name: "Run live model on 3 cases" }).click();
  await expect(page.getByTestId("spot-EX-1041").getByTestId("spot-verdict")).toHaveText("MATCH", { timeout: 20_000 });
  await expect(page.getByTestId("spot-EX-1045").getByTestId("spot-verdict")).toHaveText("MATCH", { timeout: 20_000 });
  await expect(page.getByTestId("spot-EX-1048").getByTestId("spot-verdict")).toHaveText("MISMATCH", { timeout: 20_000 });
});
