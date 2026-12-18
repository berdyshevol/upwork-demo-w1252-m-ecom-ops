import { describe, expect, it } from "vitest";
import { createJob, pollJob } from "@/lib/gateway";
import { cookieValue, isHandle, newHandle, verifyCookie } from "@/lib/handle";

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("gateway client", () => {
  it("is off without a URL and never calls fetch", async () => {
    let called = false;
    const r = await createJob(undefined, "p", (async () => { called = true; return res(200, {}); }) as typeof fetch);
    expect(r).toMatchObject({ ok: false, reason: "off" });
    expect(called).toBe(false);
  });
  it("maps 429 to rate_limited and returns the job id on success", async () => {
    expect(await createJob("https://g/ask", "p", (async () => res(429, {})) as typeof fetch)).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(await createJob("https://g/ask", "p", (async () => res(200, { id: 7 })) as typeof fetch)).toEqual({ ok: true, id: "7" });
  });
  it("polls running -> done", async () => {
    expect(await pollJob("https://g/ask", "7", (async () => res(200, { status: "running" })) as typeof fetch)).toEqual({ status: "running" });
    expect(await pollJob("https://g/ask", "7", (async () => res(200, { status: "done", response: " {} " })) as typeof fetch)).toEqual({ status: "done", response: "{}" });
    expect((await pollJob("https://g/ask", "../x", (async () => res(200, {})) as typeof fetch)).status).toBe("error");
  });
});

describe("handle cookie", () => {
  it("verifies a genuine cookie and rejects a forged one", () => {
    const h = newHandle();
    expect(isHandle(h)).toBe(true);
    const v = cookieValue("s3cret", h, "42");
    expect(verifyCookie("s3cret", h, v)).toEqual({ ok: true, jobId: "42" });
    expect(verifyCookie("s3cret", h, v.replace("42.", "43."))).toMatchObject({ ok: false, status: 403 });
    expect(verifyCookie("other", h, v)).toMatchObject({ ok: false, status: 403 });
  });
});
