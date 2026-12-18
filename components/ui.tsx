import type { ReactNode } from "react";
import { CLASS_LABEL } from "@/lib/agent";
import type { CaseStatus } from "@/lib/review";
import type { Channel, Classification, Priority } from "@/lib/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("rounded-xl border border-slate-200 bg-white shadow-sm", className)}>{children}</section>;
}

export function CardHead({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function SampleTag() {
  return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800">Sample data</span>;
}

export function SimTag({ children = "Simulated" }: { children?: ReactNode }) {
  return <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-800">{children}</span>;
}

const CHANNEL: Record<Channel, string> = { shopify: "bg-emerald-50 text-emerald-800 ring-emerald-200", amazon: "bg-orange-50 text-orange-800 ring-orange-200" };
export function ChannelBadge({ c }: { c: Channel }) {
  return <span className={cx("inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1", CHANNEL[c])}>{c === "shopify" ? "Shopify" : "Amazon"}</span>;
}

const PRIO: Record<Priority, string> = { P1: "bg-rose-600 text-white", P2: "bg-amber-500 text-white", P3: "bg-slate-200 text-slate-700" };
export function PriorityBadge({ p }: { p: Priority }) {
  return <span className={cx("inline-flex rounded px-1.5 py-0.5 text-[11px] font-bold", PRIO[p])}>{p}</span>;
}

export function ClassBadge({ c }: { c: Classification }) {
  return <span className="inline-flex whitespace-nowrap rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">{CLASS_LABEL[c]}</span>;
}

const STATUS: Record<CaseStatus, string> = {
  "Needs approval": "bg-sky-50 text-sky-800 ring-sky-200",
  Approved: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  Reviewed: "bg-slate-100 text-slate-700 ring-slate-200",
  Escalated: "bg-rose-50 text-rose-800 ring-rose-200",
  "Taken over": "bg-slate-100 text-slate-700 ring-slate-200",
};
export function StatusBadge({ s }: { s: CaseStatus }) {
  return <span data-testid="case-status" className={cx("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", STATUS[s])}>{s}</span>;
}

export function Confidence({ value, abstained }: { value: number; abstained?: boolean }) {
  // An abstain has no recommendation to be confident about: show that, not a percentage.
  if (abstained) {
    return <span className="whitespace-nowrap text-xs font-semibold text-rose-700" aria-label="No recommendation (abstained)">No recommendation</span>;
  }
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2" aria-label={`Confidence ${pct}%`}>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
        <div className={cx("h-full rounded-full", pct >= 85 ? "bg-emerald-500" : "bg-amber-500")} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-semibold tabular-nums text-slate-700">{pct}%</span>
    </div>
  );
}
