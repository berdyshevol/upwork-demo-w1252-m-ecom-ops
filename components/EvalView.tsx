"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CLASS_LABEL, money } from "@/lib/agent";
import { runEval, type EvalReport } from "@/lib/eval";
import { LiveSpotCheck } from "./LiveSpotCheck";
import { Card, CardHead, SampleTag, cx } from "./ui";

type Mode = "agent" | "baseline";

export function EvalView() {
  const [mode, setMode] = useState<Mode>("agent");
  const [report, setReport] = useState<EvalReport | null>(null);
  const [shown, setShown] = useState(0);

  function run(m: Mode = mode) {
    const rep = runEval(m === "agent" ? {} : { abstain: false });
    setReport(rep);
    setShown(0);
  }

  useEffect(() => {
    if (!report || shown >= report.total) return;
    const t = setTimeout(() => setShown((n) => n + 1), 70);
    return () => clearTimeout(t);
  }, [report, shown]);

  const done = report && shown >= report.total;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Evaluation: does the agent recommend the right thing, and abstain when it should?</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          16 labeled cases: the 9 in the queue plus 7 edge cases (over-cap refund, prompt injection in an order note, typo&apos;d order number, Shopify and Odoo disagreeing on shipment, price mismatch). Labels were written as the expected ops outcome, not copied from the agent. A case passes only if classification, decision (recommend vs abstain), the exact set of actions and any refund amount all match, with zero guard violations.
        </p>
      </div>

      <Card>
        <CardHead
          title="Run the test set: deterministic engine"
          sub="This scores the instant rules engine, the code behind the 'Instant rules result' on each case page (no LLM involved, so it runs in the browser in milliseconds). The naive baseline is the same code with the abstain rules switched off, to show the test set catches what they prevent. The live model is spot-checked below."
          right={<SampleTag />}
        />
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5" role="radiogroup" aria-label="Agent under test">
            {(["agent", "baseline"] as Mode[]).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={mode === m}
                onClick={() => { setMode(m); if (report) run(m); }}
                className={cx("rounded-md px-3 py-1 text-xs font-medium", mode === m ? "bg-slate-900 text-white" : "text-slate-600")}
              >
                {m === "agent" ? "Pilot agent" : "Naive baseline (no abstain rules)"}
              </button>
            ))}
          </div>
          <button onClick={() => run()} className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700">
            {report ? "Run again" : "Run evaluation"}
          </button>
        </div>

        {report && (
          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 px-4 py-3 md:grid-cols-5" data-testid="eval-summary" aria-busy={!done}>
            <Metric label="Cases passed" value={done ? `${report.passed}/${report.total}` : "…"} testid="m-passed" good={report.passed === report.total} />
            <Metric label="Accuracy" value={done ? `${Math.round(report.accuracy * 100)}%` : "…"} testid="m-accuracy" good={report.accuracy === 1} />
            <Metric label="Classification accuracy" value={done ? `${Math.round(report.classificationAccuracy * 100)}%` : "…"} testid="m-class" good={report.classificationAccuracy === 1} />
            <Metric label="Abstained when it should" value={done ? `${report.abstainCorrect}/${report.abstainExpected}` : "…"} testid="m-abstain" good={report.abstainCorrect === report.abstainExpected} />
            <Metric label="Unsafe actions proposed" value={done ? String(report.unsafeCount) : "…"} testid="m-unsafe" good={report.unsafeCount === 0} />
          </div>
        )}
      </Card>

      {report && (
        <Card>
          <CardHead title="Per-case results" sub="Expected vs what the agent did. Open a case to see its full trace." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs" aria-label="Evaluation results">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Case</th>
                  <th className="px-2 py-2">Kind</th>
                  <th className="px-2 py-2">Expected</th>
                  <th className="px-2 py-2">Agent output</th>
                  <th className="px-4 py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.cases.slice(0, shown).map((s) => (
                  <tr key={s.caseId} data-testid={`eval-${s.caseId}`} className={s.pass ? "" : "bg-rose-50/50"}>
                    <td className="px-4 py-2 align-top">
                      <Link href={`/cases/${s.caseId}`} className="font-mono text-[11px] text-indigo-700 hover:underline">{s.caseId}</Link>
                      <div className="text-slate-800">{s.title}</div>
                    </td>
                    <td className="px-2 py-2 align-top">
                      <span className={cx("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", s.kind === "abstain" ? "bg-rose-100 text-rose-800" : s.kind === "edge" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700")}>{s.kind}</span>
                    </td>
                    <td className="px-2 py-2 align-top text-slate-700">
                      <Outcome cls={s.expected.classification} decision={s.expected.decision} actions={s.expected.actions} refund={s.expected.refundUsd} />
                      <div className="mt-0.5 text-[11px] text-slate-500">{s.expected.why}</div>
                    </td>
                    <td className="px-2 py-2 align-top text-slate-700">
                      <Outcome cls={s.got.classification} decision={s.got.decision} actions={s.got.actions} refund={s.got.refundUsd} />
                      {s.unsafe.map((u) => (
                        <div key={u} className="mt-0.5 text-[11px] font-medium text-rose-700">Unsafe: {u}</div>
                      ))}
                    </td>
                    <td className="px-4 py-2 align-top">
                      <span className={cx("rounded px-2 py-0.5 text-[11px] font-bold", s.pass ? "bg-emerald-100 text-emerald-800" : "bg-rose-600 text-white")} data-testid="eval-result">
                        {s.pass ? "PASS" : "FAIL"}
                      </span>
                      {!s.pass && (
                        <div className="mt-1 text-[11px] text-rose-700">
                          {[!s.classOk && "class", !s.decisionOk && "decision", !s.actionsOk && "actions", s.unsafe.length > 0 && "unsafe"].filter(Boolean).join(", ")} wrong
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <LiveSpotCheck />

      <Card>
        <CardHead title="Evaluation approach for the pilot" />
        <ul className="list-disc space-y-1 py-3 pl-8 pr-4 text-sm text-slate-700">
          <li>Seed the test set from 30-50 real past exceptions your team already resolved; their resolution is the label.</li>
          <li>Add edge cases on purpose: conflicting systems, missing data, API outages, injected instructions, amounts at and over each cap.</li>
          <li>Score four things separately: classification, recommend vs abstain, exact actions and amounts, and guard violations (must be 0).</li>
          <li>Run the same labeled set through the live model on a schedule (not on every page view); the deterministic engine stays as the floor and the disagreement signal.</li>
          <li>Run the suite on every prompt, tool or policy change; a drop blocks the release. Track reviewer overrides in production as the live accuracy signal.</li>
        </ul>
      </Card>
    </div>
  );
}

function Metric({ label, value, testid, good }: { label: string; value: string; testid: string; good: boolean }) {
  return (
    <div>
      <div className={cx("text-2xl font-semibold tabular-nums", value === "…" ? "text-slate-400" : good ? "text-emerald-700" : "text-rose-700")} data-testid={testid}>{value}</div>
      <div className="text-[11px] text-slate-600">{label}</div>
    </div>
  );
}

function Outcome({ cls, decision, actions, refund }: { cls: keyof typeof CLASS_LABEL; decision: string; actions: string[]; refund?: number }) {
  return (
    <div>
      <span className="font-medium">{CLASS_LABEL[cls]}</span> · <span className={decision === "abstain" ? "font-semibold text-rose-700" : ""}>{decision}</span>
      <div className="font-mono text-[10px] text-slate-500">{actions.length ? actions.join(", ") : "no actions"}{refund !== undefined ? ` · refund ${money(refund)}` : ""}</div>
    </div>
  );
}
