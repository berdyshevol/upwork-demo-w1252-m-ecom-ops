import { cookies } from "next/headers";
import { parseCaseReview } from "@/lib/caseModel";
import { pollJob } from "@/lib/gateway";
import { HANDLE_COOKIE_PREFIX, isHandle, verifyCookie } from "@/lib/handle";
import { readReviewInput } from "@/lib/reviewInput";

/**
 * One status check of a live case review. Only the browser holding the signed
 * cookie for the handle can poll. The raw model text never leaves the server:
 * it is parsed into a structured CaseReview, or reported as unreadable.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: handle } = await ctx.params;
  const headers = { "cache-control": "no-store" };
  if (!isHandle(handle)) return Response.json({ status: "error", message: "Not found." }, { status: 404, headers });

  const input = readReviewInput(await req.json().catch(() => null));
  if (!input.ok) return Response.json({ status: "error", message: input.error }, { status: input.status, headers });

  const jar = await cookies();
  const name = `${HANDLE_COOKIE_PREFIX}${handle}`;
  const value = jar.get(name)?.value;
  if (!value) return Response.json({ status: "error", message: "Not found." }, { status: 404, headers });

  const secret = process.env.DEMO_HANDLE_SECRET;
  if (!secret) return Response.json({ status: "error", message: "Shared model is off." }, { status: 503, headers });
  const verified = verifyCookie(secret, handle, value);
  if (!verified.ok) {
    return Response.json({ status: "error", message: verified.status === 403 ? "Forbidden." : "Not found." }, { status: verified.status, headers });
  }

  const result = await pollJob(process.env.DEMO_LLM_URL, verified.jobId);
  if (result.status === "running") return Response.json({ status: "running" }, { headers });
  jar.delete({ name, path: "/api/review" });
  if (result.status === "error") return Response.json({ status: "error", message: result.message }, { headers });
  const review = parseCaseReview(result.response, input.r.trace.length);
  return Response.json(review ? { status: "done", parsed: true, review } : { status: "done", parsed: false }, { headers });
}
