"use client";

import Link from "next/link";
import { shortTime } from "@/lib/format";
import { useReview } from "./ReviewProvider";
import { Card, CardHead, cx } from "./ui";

const OUTCOME_STYLE: Record<string, string> = {
  approved: "bg-emerald-100 text-emerald-800",
  rejected: "bg-slate-200 text-slate-700",
  edited: "bg-sky-100 text-sky-800",
  refused: "bg-rose-100 text-rose-800",
  taken_over: "bg-amber-100 text-amber-800",
  proposed: "bg-indigo-100 text-indigo-800",
};

export function AuditView() {
  const { state, loaded, reset } = useReview();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Audit log</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Every reviewer decision: who approved, rejected or edited which action, and every action the guard refused. In the pilot this is an append-only table in your database; in this demo it lives in your browser only, so each visitor sees their own log.
        </p>
      </div>
      <Card>
        <CardHead
          title={`${state.audit.length} entries`}
          right={<button onClick={() => { if (window.confirm("Clear your approvals, edits and audit log in this browser?")) reset(); }} className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50">Clear my log and decisions</button>}
        />
        {loaded && state.audit.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-500">
            Nothing yet. Open a case in the <Link href="/" className="underline">queue</Link> and approve, reject or edit a drafted action.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs" aria-label="Audit log">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">When</th>
                  <th className="px-2 py-2">Reviewer</th>
                  <th className="px-2 py-2">Case</th>
                  <th className="px-2 py-2">Outcome</th>
                  <th className="px-2 py-2">Action</th>
                  <th className="px-4 py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.audit.map((e, i) => (
                  <tr key={i} data-testid="audit-row">
                    <td className="whitespace-nowrap px-4 py-2 text-slate-500">{shortTime(e.at)}</td>
                    <td className="px-2 py-2 font-medium">{e.by}</td>
                    <td className="px-2 py-2"><Link href={`/cases/${e.caseId}`} className="font-mono text-indigo-700 hover:underline">{e.caseId}</Link></td>
                    <td className="px-2 py-2"><span className={cx("rounded px-1.5 py-0.5 text-[10px] font-bold uppercase", OUTCOME_STYLE[e.outcome])}>{e.outcome.replace("_", " ")}</span></td>
                    <td className="px-2 py-2">{e.action}</td>
                    <td className="px-4 py-2 text-slate-600">{e.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
