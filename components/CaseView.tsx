"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ABSTAIN_THRESHOLD, CLASS_LABEL, money } from "@/lib/agent";
import { shortTime } from "@/lib/format";
import { ACTION_LABEL, ALLOWED_ACTIONS, NOT_ALLOWED_EXAMPLES } from "@/lib/guard";
import { actionsFor, approve, caseStatus, edit, proposeManual, reject, takeOver, type Outcome, type ReviewState } from "@/lib/review";
import { TOOL_SPECS } from "@/lib/tools";
import type { AgentResult, ExceptionCase, ProposedAction, ToolCall } from "@/lib/types";
import { LiveReview } from "./LiveReview";
import { useReview } from "./ReviewProvider";
import { Card, CardHead, ChannelBadge, ClassBadge, Confidence, PriorityBadge, SampleTag, SimTag, StatusBadge, cx } from "./ui";

const SYS_STYLE: Record<string, string> = {
  Shopify: "bg-emerald-50 text-emerald-800",
  Amazon: "bg-orange-50 text-orange-800",
  Odoo: "bg-purple-50 text-purple-800",
  Carrier: "bg-sky-50 text-sky-800",
  Policy: "bg-slate-100 text-slate-700",
};

export function CaseView({ c, r, inQueue }: { c: ExceptionCase; r: AgentResult; inQueue: boolean }) {
  const { state } = useReview();
  const [shown, setShown] = useState(0);
  const [run, setRun] = useState(0);
  const total = r.trace.length;

  useEffect(() => {
    setShown(0);
    let i = 0;
    const t = setInterval(() => {
      i++;
      setShown(i);
      if (i >= total) clearInterval(t);
    }, 180);
    return () => clearInterval(t);
  }, [run, total]);

  const finished = shown >= total;
  const status = caseStatus(state, r);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <Link href={inQueue ? "/" : "/eval"} className="hover:underline">{inQueue ? "Exceptions queue" : "Evaluation"}</Link>
        <span>/</span>
        <span className="font-mono">{c.id}</span>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight sm:text-xl">{c.title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <PriorityBadge p={c.priority} />
            <ChannelBadge c={c.channel} />
            <span className="font-mono">{c.orderRef}</span>
            <span>· {c.source}</span>
            <span>· opened {shortTime(c.openedAt)}</span>
            <span>· tagged &quot;{c.reportedAs}&quot;</span>
            {!inQueue && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase">evaluation case</span>}
          </div>
        </div>
        <StatusBadge s={status} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHead title="Incoming message" right={<SampleTag />} />
            <p className="px-4 py-3 text-sm italic text-slate-700">&ldquo;{c.customerMessage}&rdquo;</p>
          </Card>

          <Card>
            <CardHead
              title="Investigation trace"
              sub={`${total} tool calls, read-only. Mock data standing in for the live connectors.`}
              right={
                <button onClick={() => setRun((n) => n + 1)} className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50">
                  Replay
                </button>
              }
            />
            <ol className="divide-y divide-slate-100" aria-label="Tool calls">
              {r.trace.slice(0, shown).map((t) => (
                <TraceStep key={`${t.step}`} t={t} />
              ))}
              {!finished && <li className="px-4 py-2.5 text-xs text-slate-500">Calling tools…</li>}
            </ol>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {finished ? <Assessment r={r} /> : <Card className="px-4 py-6 text-sm text-slate-500">Waiting for the investigation to finish…</Card>}
          {finished && <LiveReview c={c} r={r} />}
          {finished && (r.decision === "abstain" ? <AbstainPanel r={r} /> : <ApprovalPanel r={r} />)}
          {finished && <CaseAudit caseId={c.id} state={state} />}
        </div>
      </div>
    </div>
  );
}

function TraceStep({ t }: { t: ToolCall }) {
  const spec = TOOL_SPECS.find((s) => s.name === t.tool);
  const args = Object.entries(t.args).map(([k, v]) => `${k}: "${v}"`).join(", ");
  return (
    <li className="scroll-mt-4 px-4 py-2.5 target:bg-indigo-50" data-testid="trace-step" id={`trace-T${t.step}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">{t.step}</span>
        <code className="break-all text-xs font-semibold text-indigo-700">
          {t.tool}({args})
        </code>
        <span className={cx("rounded px-1.5 py-0.5 text-[10px] font-semibold", t.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>
          {t.ok ? "200 OK" : "ERROR"}
        </span>
        {t.attempt > 1 && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">retry {t.attempt - 1}</span>}
        <span className="ml-auto text-[11px] tabular-nums text-slate-400">{t.ms} ms</span>
      </div>
      {t.ok ? (
        <details className="mt-1 pl-7">
          <summary className="cursor-pointer text-[11px] text-slate-500">
            {spec?.system} result{isNotFoundish(t.result) ? ": not found" : ""}
          </summary>
          <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-slate-900 p-2 text-[11px] leading-snug text-slate-100">{JSON.stringify(t.result, null, 2)}</pre>
        </details>
      ) : (
        <p className="mt-1 pl-7 text-xs text-rose-700">{t.error}</p>
      )}
    </li>
  );
}

function isNotFoundish(v: unknown) {
  return !!v && typeof v === "object" && (v as { found?: boolean }).found === false;
}

function Assessment({ r }: { r: AgentResult }) {
  const abstained = r.decision === "abstain";
  return (
    <Card>
      <CardHead
        title={
          <span className="flex items-center gap-2">
            Instant rules result
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">Deterministic</span>
          </span>
        }
        sub="Coded checks over the tool outputs: same input, same answer. Drafts the actions below."
        right={
          <div className="flex items-center gap-2">
            {!abstained && <span className="text-[11px] text-slate-500">Confidence</span>}
            <Confidence value={r.confidence} abstained={abstained} />
          </div>
        }
      />
      <div className="space-y-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Classification</span>
          <ClassBadge c={r.classification} />
          <span className={cx("rounded px-1.5 py-0.5 text-[11px] font-bold uppercase", abstained ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800")} data-testid="decision">
            {abstained ? "Abstain" : "Recommend"}
          </span>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">What happened</h3>
          <p className="mt-0.5 text-sm text-slate-800" data-testid="summary">{r.summary}</p>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Evidence</h3>
          <ul className="mt-1 space-y-1" aria-label="Evidence">
            {r.evidence.map((e, i) => (
              <li key={i} className="flex flex-col gap-0.5 rounded-md border border-slate-100 px-2 py-1.5 sm:flex-row sm:items-start sm:gap-2">
                <span className={cx("w-fit shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold", SYS_STYLE[e.system])}>{e.system}</span>
                <span className="min-w-0 flex-1 text-xs text-slate-800">{e.fact}</span>
                <code className="shrink-0 break-all text-[10px] text-slate-400">{e.field}</code>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Policy</h3>
          {r.policy ? (
            <p className="mt-0.5 text-sm text-slate-800" data-testid="policy">
              <span className="font-mono font-semibold">{r.policy.id}</span> {r.policy.title}: <span className="text-slate-600">{r.policy.text}</span>
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-slate-600" data-testid="policy">No clause applies (see below).</p>
          )}
        </div>
        <div className={cx("rounded-lg px-3 py-2", abstained ? "bg-rose-50" : "bg-slate-50")}>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recommended next step</h3>
          <p className="mt-0.5 text-sm font-medium text-slate-900" data-testid="recommendation">{r.recommendation}</p>
        </div>
      </div>
    </Card>
  );
}

function ReviewerField() {
  const { state, update } = useReview();
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      Reviewer
      <input
        aria-label="Reviewer name"
        value={state.reviewer}
        onChange={(e) => update((s) => ({ ...s, reviewer: e.target.value.slice(0, 60) }))}
        className="w-48 rounded-md border border-slate-300 px-2 py-1 text-xs"
      />
    </label>
  );
}

function useApply() {
  const { state, update } = useReview();
  const [error, setError] = useState<string | null>(null);
  const apply = (fn: (s: ReviewState, now: string) => Outcome): boolean => {
    const out = fn(state, new Date().toISOString());
    update(() => out.state);
    setError(out.result.ok ? null : out.result.reason);
    return out.result.ok;
  };
  return { apply, error, setError };
}

function ApprovalPanel({ r }: { r: AgentResult }) {
  const { state } = useReview();
  const acts = actionsFor(state, r);
  const { apply, error } = useApply();
  const [type, setType] = useState<string>("issue_store_credit");
  const [amount, setAmount] = useState("");

  return (
    <Card>
      <CardHead
        title="Drafted actions: human approval required"
        sub="Nothing executes without an approval. Each approval is re-checked by the guard and written to the audit log."
        right={<ReviewerField />}
      />
      <ul className="divide-y divide-slate-100" aria-label="Drafted actions">
        {acts.map((a) => (
          <ActionRow key={a.key} r={r} a={a} />
        ))}
      </ul>
      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
        <h3 className="text-xs font-semibold text-slate-700">Propose another action (tests the allow-list)</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Action type" value={type} onChange={(e) => setType(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs">
            <optgroup label="On the allow-list">
              {ALLOWED_ACTIONS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </optgroup>
            <optgroup label="Not on the allow-list">
              {NOT_ALLOWED_EXAMPLES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </optgroup>
          </select>
          <input aria-label="Amount" inputMode="decimal" placeholder="Amount $" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-24 rounded-md border border-slate-300 px-2 py-1 text-xs" />
          <button
            onClick={() => apply((s, now) => proposeManual(s, r, type, amount.trim() ? Number(amount) : undefined, now))}
            className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700"
          >
            Propose
          </button>
        </div>
        {error && <p role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1.5 text-xs font-medium text-rose-800">Refused: {error}</p>}
      </div>
    </Card>
  );
}

function ActionRow({ r, a }: { r: AgentResult; a: ProposedAction }) {
  const { state } = useReview();
  const d = state.decisions[a.key];
  const { apply, error, setError } = useApply();
  const [editing, setEditing] = useState(false);
  const [amt, setAmt] = useState(a.amountUsd?.toString() ?? "");
  const [body, setBody] = useState(a.body ?? "");
  const isRefund = a.type === "refund_partial" || a.type === "refund_full";
  const editable = isRefund || a.type === "send_customer_message";

  return (
    <li className="px-4 py-3" data-testid="action-row">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{a.type}</span>
            <span className="text-sm font-medium text-slate-900">{a.label}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {ACTION_LABEL[a.type] ?? a.type} on {a.target}
            {a.amountUsd !== undefined && <> · <strong className="text-slate-800">{money(a.amountUsd)}</strong></>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-400">
            <SimTag /> would call {a.wouldCall}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {!d && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 ring-1 ring-sky-200" data-testid="action-status">Draft, not executed</span>}
          {d?.status === "approved" && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200" data-testid="action-status">
              Approved by {d.by}, executed (simulated)
            </span>
          )}
          {d?.status === "rejected" && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200" data-testid="action-status">
              Rejected by {d.by}
            </span>
          )}
        </div>
      </div>
      {a.body && !editing && <p className="mt-2 rounded-md border border-slate-100 bg-slate-50 px-2 py-1.5 text-xs text-slate-700">{a.body}</p>}
      {editing && (
        <div className="mt-2 space-y-2 rounded-md border border-slate-200 p-2">
          {isRefund && (
            <label className="flex items-center gap-2 text-xs">
              Amount $
              <input aria-label="Edit amount" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} className="w-24 rounded-md border border-slate-300 px-2 py-1" />
              <span className="text-[11px] text-slate-500">refundable {money(r.refundable)}{r.policy?.capUsd ? `, cap $${r.policy.capUsd}` : ""}</span>
            </label>
          )}
          {a.type === "send_customer_message" && (
            <textarea aria-label="Edit message" value={body} onChange={(e) => setBody(e.target.value.slice(0, 1000))} rows={3} className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs" />
          )}
          <div className="flex gap-2">
            <button
              onClick={() => {
                const change = isRefund ? { amountUsd: Number(amt) } : { body };
                if (apply((s, now) => edit(s, r, a, change, now))) setEditing(false);
              }}
              className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-white"
            >
              Save edit
            </button>
            <button onClick={() => { setEditing(false); setError(null); }} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs">Cancel</button>
          </div>
        </div>
      )}
      {!d && !editing && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button onClick={() => apply((s, now) => approve(s, r, a, now))} className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700">
            Approve
          </button>
          <button onClick={() => apply((s, now) => reject(s, r, a, now))} className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Reject
          </button>
          {editable && (
            <button onClick={() => setEditing(true)} className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Edit
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1.5 text-xs font-medium text-rose-800">Refused: {error}</p>}
    </li>
  );
}

function AbstainPanel({ r }: { r: AgentResult }) {
  const { state } = useReview();
  const { apply, error } = useApply();
  const t = state.takeovers[r.caseId];
  return (
    <Card className="border-rose-200">
      <CardHead title="The agent abstained" sub={`No actions drafted. The agent only recommends when the evidence agrees, a policy clause applies, and its confidence is at least ${Math.round(ABSTAIN_THRESHOLD * 100)}%.`} right={<ReviewerField />} />
      <div className="space-y-2 px-4 py-3">
        <p className="text-sm text-slate-800" data-testid="abstain-reason">
          <strong>Why:</strong> {r.abstainReason}.
        </p>
        <p className="text-sm text-slate-800">
          <strong>Escalated to:</strong> {r.escalateTo}
        </p>
        {t ? (
          <p className="text-xs font-medium text-slate-700">Taken over by {t.by} at {shortTime(t.at)}.</p>
        ) : (
          <button onClick={() => apply((s, now) => takeOver(s, r, now))} className="rounded-md bg-slate-800 px-3 py-1 text-xs font-semibold text-white">
            Take over this case
          </button>
        )}
        {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
        <p className="text-[11px] text-slate-500">Classification kept for routing: {CLASS_LABEL[r.classification]}.</p>
      </div>
    </Card>
  );
}

function CaseAudit({ caseId, state }: { caseId: string; state: ReviewState }) {
  const rows = state.audit.filter((e) => e.caseId === caseId);
  return (
    <Card>
      <CardHead title="Audit log for this case" sub="Who approved, rejected, edited or was refused what. Stored in this browser." />
      {rows.length === 0 ? (
        <p className="px-4 py-3 text-xs text-slate-500">No reviewer activity yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100" aria-label="Case audit log">
          {rows.map((e, i) => (
            <li key={i} className="px-4 py-2 text-xs" data-testid="audit-entry">
              <span className="font-semibold text-slate-800">{e.by}</span> <span className="uppercase text-slate-500">{e.outcome.replace("_", " ")}</span> {e.action}
              <div className="text-[11px] text-slate-500">{e.detail} · {shortTime(e.at)}</div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
