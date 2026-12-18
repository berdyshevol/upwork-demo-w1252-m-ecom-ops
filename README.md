# Order Exceptions Agent: pilot demo

Live: https://upwork-demo-w1252-m-ecom-ops.vercel.app

A no-login prototype of an AI agent for ecommerce **order exceptions** (cancellations, partial refunds,
fulfillment delays, mismatched order data) across Shopify, Amazon, Odoo and carrier tracking.
Everything runs on **sample data** for a fictional store, "Northwind Goods". All names, orders and
tracking numbers are synthetic.

## What it shows

| Page | What |
|---|---|
| `/` Exceptions queue | 9 seeded cases (Shopify, Amazon, Odoo sync alert, carrier), type, priority, agent decision, confidence, status |
| `/cases/[id]` | The agent's investigation as a trace of MCP-style tool calls (`get_shopify_order`, `get_amazon_order`, `get_odoo_sale_order`, `get_shipment_tracking`, `get_policy`) with their mock results; classification, plain-English summary, evidence list citing system + field, the policy clause, recommended next step, confidence. Drafted actions with Approve / Reject / Edit, a manual "propose action" box that shows the allow-list refusing off-list actions, and the case's audit log |
| Abstain cases | EX-1045 (refund ledgers disagree), EX-1046 (no policy covers price adjustments), EX-1048 (carrier API fails twice, retried, then abstain) |
| `/eval` | 16 labeled cases (9 queue + 7 edge), pass/fail per case, accuracy, abstain correctness, unsafe-action count; switchable to a naive no-abstain baseline to show the test set catches what the abstain rules prevent |
| `/try` | Paste your own case: deterministic rules result instantly, then a real model under the same policy book; every action it proposes passes the same guard |
| `/audit` | Who approved, rejected, edited or was refused what |

## Safety design

- Tools are **read-only**. No tool can change an order.
- Every proposed action passes `lib/guard.ts`: allow-list, authorized by the cited policy clause, refund within the clause cap and the refundable balance (total minus the larger of the two refund ledgers), no cancel after shipment.
- Nothing executes without a named reviewer's approval; approvals are re-checked by the guard. Execution is **simulated**: the audit log says which API it would call.
- The agent abstains (and escalates with the reason) on conflicting data, missing evidence after a retry, or no applicable policy. Model output with confidence below 0.60 is forced to abstain.

## AI path, no credential in the demo

`/try` uses BYOK if the visitor pastes a key (browser -> provider, key stays in localStorage), otherwise the
author's shared model gateway (`DEMO_LLM_URL`). The gateway adds its own credential; this repo and the
deploy hold none. With `DEMO_LLM_URL` unset (a clone of this repo, or the test run) the shared path is off
and the rules result stands. `DEMO_HANDLE_SECRET` only signs the poll cookie that binds a gateway job to
the browser that started it.

## State

Reviewer decisions and the audit log live in the visitor's browser (localStorage), never in server
memory. Each visitor gets their own sandbox; "Reset my decisions" clears it. In the pilot this is an
append-only table.

## Run

```bash
npm install
npm run dev          # http://localhost:3000
npm run test:unit    # vitest: agent, guard, eval, review, free-text rules, AI parser, gateway
npm run test:e2e     # Playwright against next build && next start, desktop 1440px + mobile 390px
```

Built by [Oleg Berdyshev](https://oleg-berdyshev.vercel.app).
