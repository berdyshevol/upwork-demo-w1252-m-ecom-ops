import { test as base, expect } from "@playwright/test";

/**
 * Every page starts with the shared-model routes answering "off", so a test
 * run (local or against the live URL) never queues a real model job. A test
 * that wants the model path registers its own route after this one; later
 * routes take precedence.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const off = { status: 503, json: { error: "Shared model is not configured on this deploy.", reason: "off" } };
    await page.route("**/api/review**", (r) => r.fulfill(off));
    await page.route("**/api/assess**", (r) => r.fulfill(off));
    await use(page);
  },
});

export { expect };
