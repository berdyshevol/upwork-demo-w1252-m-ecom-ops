"use client";

import { useEffect, useRef, useState } from "react";
import { CLASS_LABEL, money } from "@/lib/agent";
import { agreement } from "@/lib/caseModel";
import { validateAction } from "@/lib/guard";
import { cachedReview, forgetReview, liveVia, runCaseReview, type LiveOutcome } from "@/lib/liveClient";
import { policyById } from "@/lib/policies";
import { guardContext, proposeManual } from "@/lib/review";
import type { AgentResult, ExceptionCase } from "@/lib/types";
import { useReview } from "./ReviewProvider";
import { Card, CardHead, Confidence, cx } from "./ui";

type State = { kind: "working"; via: string } | LiveOutcome;

/**
 * "Live model review": a real model reads the same tool outputs as the
 * instant rules result and returns a structured decision. Shown next to the
 * rules result, never instead of the approval gate.
 */
export function LiveReview({ c, r }: { c: ExceptionCase; r: AgentResult }) {
  const { state, update } = useReview();
  const [st, setSt] = useState<State | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = useRef(0);

  async function start(force = false) {
    if (force) forgetReview(c.id);
    const cached = force ? null : cachedReview(c.id);
    if (cached) return setSt(cached);
    const my = ++run.current;
    setSt({ kind: "working", via: liveVia() });
    const out = await runCaseReview(c, r, () => run.current === my);
    if (run.current === my) setSt(out);
  }

  useEffect(() => {
    start();
    return () => {
      run.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);

  return (
    <Card className="border-indigo-200" >
      <CardHead
        title={
          <span className="flex items-center gap-2">
            Live model review
            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-800">Real LLM</span>
          </span>
        }
        sub={st && (st.kind === "working" || st.kind === "done") ? `via ${st.via}. Reads the same tool outputs as the rules result; its drafts pass the same guard and still need approval.` : "A real model reviews the same tool outputs and cites the trace steps it relied on."}
        right={
          st && st.kind !== "working" && (st.kind === "done" || st.retryable) ? (
            <button onClick={() => start(true)} className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50">
              {st.kind === "done" ? "Re-run" : "Try again"}
            </button>
          ) : undefined
        }
      />
      <div data-testid="live-review">
        {(!st || st.kind === "working") && (
          <p className="px-4 py-4 text-sm text-slate-600" data-testid="live-working">
            Model is reviewing the tool outputs… The instant rules result above stays in force until it answers (shared model queues, usually 10-40 s).
          </p>
        )}
        {st?.kind === "fallback" && <p className="px-4 py-4 text-sm text-amber-800" data-testid="live-fallback">{st.message}</p>}
        {st?.kind === "done" && <Body c={c} r={r} st={st} err={err} onAdd={(a) => {
          const out = proposeManual(state, r, a.type, a.amountUsd, new Date().toISOString(), { label: a.label, body: a.body, source: "model" });
          update(() => out.state);
          setErr(out.result.ok ? null : out.result.reason);
        }} added={(label) => (state.manual[r.caseId] ?? []).some((m) => m.label.startsWith(label))} ctx={guardContext(r, state)} />}
      </div>
    </Card>
  );
}

function Body({
  r, st, onAdd, added, ctx, err,
}: {
  c: ExceptionCase;
  r: AgentResult;
  st: Extract<LiveOutcome, { kind: "done" }>;
  onAdd: (a: { type: string; label: string; amountUsd?: number; body?: string }) => void;
  added: (label: string) => boolean;
  ctx: ReturnType<typeof guardContext>;
  err: string | null;
}) {
  const m = st.review;
  const ag = agreement(r, m);
  const abstained = m.decision === "abstain";
  const policy = m.policyId ? policyById(m.policyId) : undefined;
  // Authorization comes from the clause the code matched for this case, not from the model's citation.
  const mctx = ctx;
  return (
    <div className="space-y-2.5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">{CLASS_LABEL[m.classification]}</span>
        <span className={cx("rounded px-1.5 py-0.5 text-[11px] font-bold uppercase", abstained ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800")} data-testid="live-decision">
          {abstained ? "Abstain" : "Recommend"}
        </span>
        <span
          data-testid="live-agreement"
          className={cx("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", ag.decision && ag.classification ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-200")}
        >
          {ag.decision && ag.classification ? "Agrees with rules result" : `Disagrees with rules on ${[!ag.decision && "decision", !ag.classification && "type"].filter(Boolean).join(" and ")}: reviewer decides`}
        </span>
        <span className="ml-auto"><Confidence value={m.confidence} abstained={abstained} /></span>
      </div>
      <p className="text-sm text-slate-800" data-testid="live-summary">{m.summary}</p>
      {m.evidence.length > 0 && (
        <ul className="space-y-1" aria-label="Model evidence">
          {m.evidence.map((e, i) => (
            <li key={i} className="flex items-start gap-2 text-xs text-slate-800">
              <a href={`#trace-T${e.step}`} className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50" title="Jump to the tool call">
                T{e.step}
              </a>
              <span className="min-w-0">{e.fact}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-600">
        <span className="font-semibold uppercase text-slate-500">Policy: </span>
        {policy ? `${policy.id} ${policy.title}` : m.policyId ? `${m.policyId} (not in the policy book)` : "none cited"}
      </p>
      {abstained && m.abstainReason && <p className="rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-800"><strong>Why abstain:</strong> {m.abstainReason}</p>}
      <p className="text-sm"><span className="text-xs font-semibold uppercase text-slate-500">Next step: </span>{m.recommendation}</p>
      {m.actions.length > 0 && (
        <ul className="space-y-1" aria-label="Model drafts">
          {m.actions.map((a, i) => {
            const check = validateAction(a, mctx);
            const isAdded = added(a.label);
            return (
              <li key={i} className={cx("rounded-md border px-2 py-1.5 text-xs", check.ok ? "border-slate-200" : "border-rose-200 bg-rose-50")} data-testid="live-action">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="basis-full font-mono text-[10px] text-slate-500 sm:basis-auto">{a.type}</span>
                  <span className="min-w-0 flex-1">{a.label}{a.amountUsd !== undefined && !a.label.includes("$") ? ` ${money(a.amountUsd)}` : ""}</span>
                  {check.ok && (
                    <button disabled={isAdded} onClick={() => onAdd(a)} className="rounded-md border border-slate-300 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-50 disabled:opacity-50">
                      {isAdded ? "In approval queue" : "Add to approval queue"}
                    </button>
                  )}
                </div>
                <div className={cx("mt-0.5 text-[11px] font-medium", check.ok ? "text-sky-800" : "text-rose-800")}>
                  {check.ok ? "Guard: allowed as a draft, needs human approval" : `Refused by guard: ${check.reason}`}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {err && <p className="rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-800">Refused: {err}</p>}
    </div>
  );
}
