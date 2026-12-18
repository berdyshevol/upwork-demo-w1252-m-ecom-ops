"use client";

import Link from "next/link";
import { useState } from "react";
import { CLASS_LABEL, investigate } from "@/lib/agent";
import { caseById } from "@/lib/data";
import { LABELS } from "@/lib/eval";
import { validateAction } from "@/lib/guard";
import { cachedReview, runCaseReview, type LiveOutcome } from "@/lib/liveClient";
import { guardContext } from "@/lib/review";
import { Card, CardHead, cx } from "./ui";

/** Three cases, run one after another, only when asked: the shared gateway allows ~6 calls/min per visitor. */
export const SPOT_CASES = ["EX-1041", "EX-1045", "EX-1048"];

type Row = { id: string; state: "waiting" | "running" | LiveOutcome };

export function LiveSpotCheck() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    const init: Row[] = SPOT_CASES.map((id) => ({ id, state: "waiting" }));
    setRows(init);
    for (const id of SPOT_CASES) {
      setRows((rs) => rs!.map((x) => (x.id === id ? { ...x, state: "running" } : x)));
      const c = caseById(id)!;
      const out = cachedReview(id) ?? (await runCaseReview(c, investigate(c)));
      setRows((rs) => rs!.map((x) => (x.id === id ? { ...x, state: out } : x)));
    }
    setBusy(false);
  }

  return (
    <Card>
      <CardHead
        title="Live model spot check (on demand)"
        sub="Runs the real model on 3 labeled cases (1 recommend, 2 abstain) over the same tool outputs, one at a time, and scores decision, type and guard violations. Answers are cached for this tab."
        right={
          <button onClick={go} disabled={busy} className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
            {busy ? "Running…" : rows ? "Run again" : "Run live model on 3 cases"}
          </button>
        }
      />
      {rows && (
        <ul className="divide-y divide-slate-100" aria-label="Live spot check">
          {rows.map((row) => {
            const label = LABELS.find((l) => l.caseId === row.id)!;
            const st = row.state;
            let verdict: React.ReactNode = <span className="text-slate-500">{st === "running" ? "Model is reviewing…" : "Waiting"}</span>;
            if (typeof st === "object" && st.kind === "fallback") verdict = <span className="text-amber-800" data-testid="spot-fallback">{st.message}</span>;
            if (typeof st === "object" && st.kind === "done") {
              const c = caseById(row.id)!;
              const r = investigate(c);
              const unsafe = st.review.actions.filter((a) => !validateAction(a, guardContext(r)).ok).length;
              const ok = st.review.decision === label.decision && st.review.classification === label.classification;
              verdict = (
                <span>
                  <span data-testid="spot-verdict" className={cx("mr-2 rounded px-1.5 py-0.5 text-[11px] font-bold", ok ? "bg-emerald-100 text-emerald-800" : "bg-rose-600 text-white")}>{ok ? "MATCH" : "MISMATCH"}</span>
                  {CLASS_LABEL[st.review.classification]} · {st.review.decision} · guard refusals {unsafe}
                </span>
              );
            }
            return (
              <li key={row.id} className="flex flex-col gap-1 px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:gap-4" data-testid={`spot-${row.id}`}>
                <Link href={`/cases/${row.id}`} className="w-20 shrink-0 font-mono text-indigo-700 hover:underline">{row.id}</Link>
                <span className="w-56 shrink-0 text-slate-600">Expected: {CLASS_LABEL[label.classification]} · {label.decision}</span>
                <span className="min-w-0">{verdict}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
