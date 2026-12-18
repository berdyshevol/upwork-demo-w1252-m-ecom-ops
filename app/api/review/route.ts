import { cookies } from "next/headers";
import { buildCasePrompt } from "@/lib/caseModel";
import { createJob } from "@/lib/gateway";
import { cookieValue, HANDLE_COOKIE_PREFIX, HANDLE_TTL_SECONDS, newHandle } from "@/lib/handle";
import { allow, clientIp } from "@/lib/ratelimit";
import { readReviewInput } from "@/lib/reviewInput";

/**
 * Starts a live model review of one case on the author's shared model gateway.
 * The browser sends only a case id; the prompt (tool outputs + policy book) is
 * built here, so this route cannot be used as a generic relay. The demo holds
 * no credential: DEMO_LLM_URL points at a gateway that adds its own.
 */
export async function POST(req: Request) {
  const input = readReviewInput(await req.json().catch(() => null));
  if (!input.ok) return Response.json({ error: input.error }, { status: input.status });

  const secret = process.env.DEMO_HANDLE_SECRET;
  const base = secret ? process.env.DEMO_LLM_URL : undefined;
  if (!base) return Response.json({ error: "Shared model is not configured on this deploy.", reason: "off" }, { status: 503 });
  if (!allow(clientIp(req))) {
    return Response.json({ error: "Too many requests, try again in a minute.", reason: "rate_limited" }, { status: 429 });
  }

  const result = await createJob(base, buildCasePrompt(input.c, input.r));
  if (!result.ok) {
    const status = result.reason === "off" ? 503 : result.reason === "rate_limited" ? 429 : 502;
    return Response.json({ error: result.message, reason: result.reason }, { status });
  }
  const handle = newHandle();
  (await cookies()).set(`${HANDLE_COOKIE_PREFIX}${handle}`, cookieValue(secret!, handle, result.id), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/review",
    maxAge: HANDLE_TTL_SECONDS,
  });
  return Response.json({ id: handle });
}
