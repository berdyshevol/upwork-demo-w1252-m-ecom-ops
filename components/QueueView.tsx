"use client";

import Link from "next/link";
import { useMemo } from "react";
import { investigate } from "@/lib/agent";
import { QUEUE } from "@/lib/data";
import { ageLabel } from "@/lib/format";
import { actionsFor, caseStatus } from "@/lib/review";
import { useReview } from "./ReviewProvider";
import { Card, CardHead, ChannelBadge, ClassBadge, Confidence, PriorityBadge, SampleTag, StatusBadge, cx } from "./ui";

export function QueueView() {
  const { state, reset } = useReview();
  const rows = useMemo(() => QUEUE.map((c) => ({ c, r: investigate(c) })), []);
  const statuses = rows.map(({ r }) => caseStatus(state, r));
  const pendingActions = rows.reduce((n, { r }) => n + actionsFor(state, r).filter((a) => !state.decisions[a.key]).length, 0);
  const approved = Object.values(state.decisions).filter((d) => d.status === "approved").length;
  const escalated = rows.filter(({ r }) => r.decision === "abstain").length;

  const open = statuses.filter((s) => s === "Needs approval" || s === "Escalated").length;
  const tiles = [
    { label: "Open exceptions", value: open, note: `of ${rows.length}; resolved when every draft is decided or a person takes over` },
    { label: "Drafted actions awaiting approval", value: pendingActions, note: "nothing runs until approved" },
    { label: "Agent abstained, escalated", value: escalated, note: "conflicting data or no policy" },
    { label: "Approved by you", value: approved, note: "executed (simulated)" },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="px-4 py-3">
            <div className="text-2xl font-semibold tabular-nums" data-testid={`tile-${t.label}`}>{t.value}</div>
            <div className="text-xs font-medium text-slate-700">{t.label}</div>
            <div className="text-[11px] text-slate-500">{t.note}</div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHead
          title="Exceptions queue"
          sub="The agent has already investigated each case. Open one to see its tool calls, evidence and the drafted actions."
          right={
            <div className="flex items-center gap-2">
              <SampleTag />
              <button onClick={() => { if (window.confirm("Clear your approvals, edits and audit log in this browser?")) reset(); }} className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50">
                Reset my decisions
              </button>
            </div>
          }
        />
        <div className="hidden lg:block">
          <table className="w-full text-left text-sm" aria-label="Exceptions queue">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Case</th>
                <th className="px-2 py-2 font-semibold">Channel / order</th>
                <th className="px-2 py-2 font-semibold">Type (agent)</th>
                <th className="px-2 py-2 font-semibold">Priority</th>
                <th className="px-2 py-2 font-semibold">Agent</th>
                <th className="px-2 py-2 font-semibold">Confidence</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-4 py-2 text-right font-semibold">Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ c, r }, i) => (
                <tr key={c.id} data-testid={`row-${c.id}`} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <Link href={`/cases/${c.id}`} className="group block">
                      <span className="font-mono text-[11px] text-slate-500">{c.id}</span>
                      <span className="block font-medium text-slate-900 group-hover:underline">{c.title}</span>
                      <span className="text-[11px] text-slate-500">{c.source}</span>
                    </Link>
                  </td>
                  <td className="px-2 py-2.5">
                    <ChannelBadge c={c.channel} />
                    <div className="mt-0.5 font-mono text-[11px] text-slate-600">{c.orderRef}</div>
                  </td>
                  <td className="px-2 py-2.5"><ClassBadge c={r.classification} /></td>
                  <td className="px-2 py-2.5"><PriorityBadge p={c.priority} /></td>
                  <td className="px-2 py-2.5">
                    <span className={cx("text-xs font-semibold", r.decision === "abstain" ? "text-rose-700" : "text-slate-800")}>
                      {r.decision === "abstain" ? "Abstained" : `${r.actions.length} draft action${r.actions.length === 1 ? "" : "s"}`}
                    </span>
                  </td>
                  <td className="px-2 py-2.5"><Confidence value={r.confidence} abstained={r.decision === "abstain"} /></td>
                  <td className="px-2 py-2.5"><StatusBadge s={statuses[i]} /></td>
                  <td className="px-4 py-2.5 text-right text-xs tabular-nums text-slate-600">{ageLabel(c.openedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-slate-100 lg:hidden" aria-label="Exceptions queue (cards)">
          {rows.map(({ c, r }, i) => (
            <li key={c.id}>
              <Link href={`/cases/${c.id}`} className="block px-4 py-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[11px] text-slate-500">{c.id}</span>
                  <PriorityBadge p={c.priority} />
                  <ChannelBadge c={c.channel} />
                  <StatusBadge s={statuses[i]} />
                </div>
                <div className="mt-1 text-sm font-medium">{c.title}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <ClassBadge c={r.classification} />
                  <span className="font-mono">{c.orderRef}</span>
                  <span>{ageLabel(c.openedAt)} old</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
