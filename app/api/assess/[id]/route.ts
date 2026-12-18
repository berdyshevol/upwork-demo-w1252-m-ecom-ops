import { cookies } from "next/headers";
import { finishAssessment, readCaseInput } from "@/lib/ai";
import { pollJob } from "@/lib/gateway";
import { HANDLE_COOKIE_PREFIX, isHandle, verifyCookie } from "@/lib/handle";

/**
 * One status check of a shared-model job. Only the browser holding the signed
 * cookie for that handle can poll (unknown -> 404, tampered -> 403). The raw
 * model text is never returned: it is parsed into a structured assessment, or
 * replaced by the rules result (`parsed: false`) when unusable.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: handle } = await ctx.params;
  const headers = { "cache-control": "no-store" };
  if (!isHandle(handle)) return Response.json({ status: "error", message: "Not found." }, { status: 404, headers });

  const input = readCaseInput(await req.json().catch(() => null));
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
  jar.delete({ name, path: "/api/assess" });
  if (result.status === "error") return Response.json({ status: "error", message: result.message }, { headers });
  const { result: assessment, parsed } = finishAssessment(result.response, input.text);
  return Response.json({ status: "done", assessment, parsed }, { headers });
}
