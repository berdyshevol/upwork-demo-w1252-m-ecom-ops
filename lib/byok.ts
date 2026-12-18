/**
 * Optional bring-your-own-key. The key stays in this browser (localStorage)
 * and the call goes browser -> provider directly; it never reaches this
 * site's server.
 */
export type Provider = "anthropic" | "openai";
export interface Byok {
  provider: Provider;
  apiKey: string;
  model: string;
}

export const MODELS: Record<Provider, { label: string; models: string[] }> = {
  anthropic: { label: "Anthropic", models: ["claude-haiku-4-5", "claude-sonnet-4-6"] },
  openai: { label: "OpenAI", models: ["gpt-4o-mini", "gpt-4.1-mini"] },
};

const KEY = "nw-ops-byok";

export function readByok(): Byok | null {
  if (typeof window === "undefined") return null;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Byok | null;
    return v && v.apiKey && v.provider in MODELS ? v : null;
  } catch {
    return null;
  }
}

export function saveByok(b: Byok) {
  localStorage.setItem(KEY, JSON.stringify(b));
}

export function clearByok() {
  localStorage.removeItem(KEY);
}

export async function callByok(b: Byok, prompt: string, signal?: AbortSignal): Promise<string> {
  if (b.provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": b.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model: b.model, max_tokens: 1200, messages: [{ role: "user", content: prompt }] }),
    });
    if (!res.ok) throw new Error(`Anthropic returned ${res.status}`);
    const j = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (j.content ?? []).map((c) => c.text ?? "").join("");
  }
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${b.apiKey}` },
    body: JSON.stringify({ model: b.model, messages: [{ role: "user", content: prompt }], response_format: { type: "json_object" } }),
  });
  if (!res.ok) throw new Error(`OpenAI returned ${res.status}`);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? "";
}
