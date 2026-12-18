import { QueueView } from "@/components/QueueView";
import { Card, CardHead } from "@/components/ui";
import { TOOL_SPECS } from "@/lib/tools";

const SCOPE = [
  ["Map the current exception process, pick one workflow", "The queue mirrors how ops triages today: source (customer email, Amazon buyer message, Odoo sync alert), channel, priority. The pilot starts with the one workflow your team spends most time on."],
  ["Connect to ecommerce and ops data (APIs / MCP tools)", "Five read-only MCP-style tools: get_shopify_order, get_amazon_order, get_odoo_sale_order, get_shipment_tracking, get_policy. Mock data here; Shopify Admin GraphQL, SP-API, Odoo JSON-RPC and carrier APIs in the pilot."],
  ["Classify, summarize, show the information behind it", "Each case: type, plain-English summary, an evidence list naming the system and field each fact came from, the policy clause cited, and a confidence score."],
  ["Route for review; human approval before any consequential action", "Refunds, cancels, reships, Odoo edits and customer replies are drafts. Approve / Reject / Edit by a named reviewer, re-checked by the guard, written to the audit log."],
  ["Prevent unsafe or unsupported actions", "Tools are read-only. Actions must be on an allow-list, authorized by the cited clause, within refund caps and the refundable balance. Anything else is refused, even when a reviewer asks."],
  ["Test on realistic cases, edge cases and abstain cases", "Evaluation page: 16 labeled cases (9 queue + 7 edge), pass/fail per case, accuracy, abstain correctness, unsafe-action count, compared with a naive no-abstain baseline."],
  ["Error handling", "A failing carrier API is retried once, then the agent abstains with the reason instead of guessing (case EX-1048). Unparseable model output falls back to the rules result."],
];

export default function Home() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Order exceptions, investigated before anyone opens a tab</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          The agent reads Shopify, Amazon, Odoo and carrier tracking, explains what happened with the evidence behind it, and drafts the next step. A person approves anything that touches a customer, an order or a payment. When the data disagrees or no policy covers the case, it says so and escalates.
        </p>
      </div>
      <QueueView />
      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHead title="How this maps to your pilot scope" sub="Each line of the job post, and where it lives in this demo" />
          <div id="scope" className="divide-y divide-slate-100">
            {SCOPE.map(([k, v]) => (
              <div key={k} className="grid gap-1 px-4 py-2.5 md:grid-cols-[280px_1fr] md:gap-4">
                <div className="text-sm font-medium text-slate-900">{k}</div>
                <div className="text-sm text-slate-600">{v}</div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHead title="Agent tools (MCP-style, read-only)" sub="What each would call in the pilot" />
          <ul className="divide-y divide-slate-100">
            {TOOL_SPECS.map((t) => (
              <li key={t.name} className="px-4 py-2.5">
                <code className="text-xs font-semibold text-indigo-700">{t.name}({t.args.join(", ")})</code>
                <p className="text-xs text-slate-600">{t.description}</p>
                <p className="text-[11px] text-slate-400">Pilot: {t.wouldCall}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
