/**
 * Server-side client for the author's shared model gateway (the no-key path).
 *
 * The demo holds no credential: DEMO_LLM_URL points at a public gateway that
 * adds its own. When DEMO_LLM_URL is unset (a clone of this public repo, or a
 * test run) the shared path is simply off and the UI keeps the
 * deterministic rules-engine result. Protocol: POST {prompt, profile:'simple'} -> {id}; then
 * GET {base}/{id} until status leaves 'running'.
 */
export type CreateResult =
  | { ok: true; id: string }
  | { ok: false; reason: "off" | "rate_limited" | "error"; message: string };

export type PollResult =
  | { status: "running" }
  | { status: "done"; response: string }
  | { status: "error"; message: string };

export const MAX_PROMPT_CHARS = 12_000;

export async function createJob(
  base: string | undefined,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CreateResult> {
  if (!base) return { ok: false, reason: "off", message: "Shared model is not configured on this deploy." };
  if (prompt.length > MAX_PROMPT_CHARS) {
    return { ok: false, reason: "error", message: "Case text is too long for the shared model." };
  }
  try {
    const res = await fetchImpl(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, profile: "simple" }),
    });
    if (res.status === 429) {
      return { ok: false, reason: "rate_limited", message: "The shared model is busy right now. Try again in a minute, or add your own key." };
    }
    if (!res.ok) return { ok: false, reason: "error", message: `Shared model returned ${res.status}.` };
    const body = (await res.json()) as { id?: string | number };
    if (body.id === undefined || body.id === null) return { ok: false, reason: "error", message: "Shared model returned no job id." };
    return { ok: true, id: String(body.id) };
  } catch {
    return { ok: false, reason: "error", message: "Shared model is unreachable." };
  }
}

export async function pollJob(
  base: string | undefined,
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PollResult> {
  if (!base) return { status: "error", message: "Shared model is not configured on this deploy." };
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return { status: "error", message: "Bad job id." };
  try {
    const res = await fetchImpl(`${base}/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (res.status === 429) return { status: "running" }; // polling is limited too: just wait
    if (!res.ok) return { status: "error", message: `Shared model returned ${res.status}.` };
    const job = (await res.json()) as { status?: string; response?: string; error?: string };
    if (job.status === "running" || job.status === "queued" || job.status === "pending") return { status: "running" };
    if (job.status === "done" && typeof job.response === "string") return { status: "done", response: job.response.trim() };
    return { status: "error", message: job.error || "Shared model failed." };
  } catch {
    return { status: "error", message: "Shared model is unreachable." };
  }
}
