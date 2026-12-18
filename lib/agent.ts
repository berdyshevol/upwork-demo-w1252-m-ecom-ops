import { DEMO_NOW, SYSTEMS, type Systems } from "./data";
import { validateAction } from "./guard";
import { fakeLatency, isNotFound, runTool } from "./tools";
import type {
  ActionType,
  AgentResult,
  AmazonOrder,
  Classification,
  Evidence,
  ExceptionCase,
  LineItem,
  OdooSaleOrder,
  PolicyClause,
  ProposedAction,
  RequestKind,
  Shipment,
  ShopifyOrder,
  ToolCall,
  ToolName,
} from "./types";

/**
 * The order-exception agent, deterministic version.
 *
 * Investigate (read-only tool calls) -> check the evidence agrees -> find the
 * policy clause -> recommend drafted actions, or ABSTAIN and escalate. It never
 * executes anything: actions come out as drafts for a human reviewer.
 *
 * In the pilot the same loop runs with a model choosing the tool calls and
 * writing the summary; these checks stay in code around it, because "the data
 * disagrees" and "no policy covers this" must not depend on a model's mood.
 */

export const ABSTAIN_THRESHOLD = 0.6;
const MAX_ATTEMPTS = 2;

export const CLASS_LABEL: Record<Classification, string> = {
  cancellation: "Cancellation",
  partial_refund: "Partial refund",
  fulfillment_delay: "Fulfillment delay",
  data_mismatch: "Mismatched order data",
  delivery_dispute: "Delivered, not received",
  price_adjustment: "Price adjustment",
  unknown: "Unclassified",
};

export const KIND_TO_CLASS: Record<RequestKind, Classification> = {
  cancel: "cancellation",
  damaged_item: "partial_refund",
  where_is_order: "fulfillment_delay",
  sync_alert: "data_mismatch",
  not_received: "delivery_dispute",
  price_adjustment: "price_adjustment",
};

const KIND_TO_TOPIC: Record<RequestKind, string> = {
  cancel: "cancellation",
  damaged_item: "damaged",
  where_is_order: "delay",
  sync_alert: "data_sync",
  not_received: "not_received",
  price_adjustment: "price_adjustment",
};

export function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** Business days strictly after `from` up to and including `to` (Mon-Fri). */
export function businessDaysBetween(fromIso: string, toIso: string): number {
  const d = new Date(fromIso.slice(0, 10) + "T12:00:00Z");
  const end = new Date(toIso.slice(0, 10) + "T12:00:00Z");
  let n = 0;
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

interface ChannelView {
  system: "Shopify" | "Amazon";
  ref: string;
  customer: string;
  items: LineItem[];
  total: number;
  refunded: number;
  shipped: boolean;
  statusField: string;
  statusValue: string;
  refundField: string;
  totalField: string;
  note?: string;
}

function viewOf(c: ExceptionCase, raw: unknown): ChannelView {
  if (c.channel === "shopify") {
    const o = raw as ShopifyOrder;
    return {
      system: "Shopify", ref: o.name, customer: o.customer, items: o.lineItems, total: o.totalPrice, refunded: o.totalRefunded,
      shipped: o.fulfillmentStatus === "fulfilled", statusField: "order.displayFulfillmentStatus", statusValue: o.fulfillmentStatus,
      refundField: "order.totalRefundedSet", totalField: "order.totalPriceSet", note: o.note,
    };
  }
  const o = raw as AmazonOrder;
  return {
    system: "Amazon", ref: o.amazonOrderId, customer: o.buyerName, items: o.items, total: o.orderTotal, refunded: o.refunded,
    shipped: o.orderStatus === "Shipped", statusField: "OrderStatus", statusValue: o.orderStatus,
    refundField: "Refunds (financial events)", totalField: "OrderTotal",
  };
}

export interface InvestigateOptions {
  /** false = naive baseline: never abstains, always acts on the first data it sees. Used by the evaluation page. */
  abstain?: boolean;
  systems?: Systems;
  now?: string;
}

export function investigate(c: ExceptionCase, opts: InvestigateOptions = {}): AgentResult {
  const canAbstain = opts.abstain !== false;
  const systems = opts.systems ?? SYSTEMS;
  const now = opts.now ?? DEMO_NOW;
  const trace: ToolCall[] = [];
  const evidence: Evidence[] = [];
  const failures = new Map((c.toolFailures ?? []).map((f) => [f.tool, { left: f.times, error: f.error }]));
  const classification = KIND_TO_CLASS[c.request.kind];

  function call(tool: ToolName, args: Record<string, string>): { ok: true; data: unknown } | { ok: false; error: string } {
    let lastErr = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const f = failures.get(tool);
      const ms = fakeLatency(tool, args, attempt);
      if (f && f.left > 0) {
        f.left--;
        lastErr = f.error;
        trace.push({ step: trace.length + 1, tool, args, attempt, ok: false, ms: ms + 4000, error: f.error });
        continue;
      }
      const data = runTool(tool, args, systems);
      trace.push({ step: trace.length + 1, tool, args, attempt, ok: true, ms, result: data });
      return { ok: true, data };
    }
    return { ok: false, error: lastErr };
  }

  const base = { caseId: c.id, trace, classification, evidence, refundable: 0, shipped: false };

  function abstain(reason: string, escalateTo: string, summary: string, confidence = 0.3, policy?: PolicyClause, extra?: Partial<AgentResult>): AgentResult {
    return {
      ...base, ...extra, summary, policy, decision: "abstain", abstainReason: reason, escalateTo, actions: [], confidence,
      recommendation: `No recommendation. Escalate to ${escalateTo}: ${reason}`,
    };
  }

  // 1. Source order on the sales channel
  const orderRes = c.channel === "shopify"
    ? call("get_shopify_order", { name: c.orderRef })
    : call("get_amazon_order", { amazon_order_id: c.orderRef });
  const channelName = c.channel === "shopify" ? "Shopify" : "Amazon";
  if (!orderRes.ok || isNotFound(orderRes.data)) {
    evidence.push({ fact: `No order matches ${c.orderRef}`, system: channelName, field: c.channel === "shopify" ? "orders(query: name)" : "getOrder" });
    return abstain(
      `the order ${c.orderRef} was not found on ${channelName}, so nothing in the request can be verified`,
      "CX agent (confirm the order number with the customer)",
      `The customer refers to ${c.orderRef}, but ${channelName} has no such order. It is probably a typo; without the order the agent cannot check status, payments or policy.`,
      0.2,
    );
  }
  const ch = viewOf(c, orderRes.data);
  const subtotal = ch.items.reduce((s, i) => s + i.qty * i.price, 0);
  const shipping = Math.round((ch.total - subtotal) * 100) / 100;
  const totalNote = shipping > 0 ? ` (items ${money(subtotal)} + shipping ${money(shipping)})` : "";
  evidence.push({ fact: `Order total ${money(ch.total)}${totalNote}: ${ch.items.map((i) => `${i.qty} x ${i.title} @ ${money(i.price)}`).join(", ")}`, system: ch.system, field: ch.totalField });
  evidence.push({ fact: `Fulfillment status: ${ch.statusValue}`, system: ch.system, field: ch.statusField });
  if (ch.refunded > 0) evidence.push({ fact: `Already refunded ${money(ch.refunded)}`, system: ch.system, field: ch.refundField });

  // 2. ERP record
  const odooRes = call("get_odoo_sale_order", { origin: ch.ref });
  const odoo = odooRes.ok && !isNotFound(odooRes.data) ? (odooRes.data as OdooSaleOrder) : undefined;
  if (odoo) {
    evidence.push({ fact: `Odoo ${odoo.name}: picking ${odoo.pickingState}, total ${money(odoo.amountTotal)}`, system: "Odoo", field: "sale.order.picking_ids.state / amount_total" });
    if (odoo.creditNotesTotal > 0 || ch.refunded > 0) evidence.push({ fact: `Credit notes posted: ${money(odoo.creditNotesTotal)}`, system: "Odoo", field: "account.move (out_refund).amount_total" });
  }

  // 3. Carrier
  let ship: Shipment | undefined;
  let trackingError: string | undefined;
  if (odoo?.trackingRef && odoo.carrier) {
    const t = call("get_shipment_tracking", { carrier: odoo.carrier, tracking_number: odoo.trackingRef });
    if (t.ok && !isNotFound(t.data)) {
      ship = t.data as Shipment;
      const last = ship.events[0];
      evidence.push({ fact: `${ship.carrier} ${ship.trackingNumber}: ${ship.status.replace("_", " ")}${last ? ` (${last.desc}, ${last.at.slice(0, 10)})` : ""}`, system: "Carrier", field: "trackResponse.shipment.package.activity" });
    } else if (!t.ok) {
      trackingError = t.error;
    }
  }

  // 4. Policy
  const topic = KIND_TO_TOPIC[c.request.kind];
  const pRes = call("get_policy", { topic });
  const clauses = pRes.ok && !isNotFound(pRes.data) ? (pRes.data as { clauses: PolicyClause[] }).clauses : [];

  const shippedOdoo = odoo?.pickingState === "done" || !!odoo?.trackingRef;
  const shipped = ch.shipped || shippedOdoo;
  const refundable = Math.max(0, ch.total - Math.max(ch.refunded, odoo?.creditNotesTotal ?? 0));
  base.refundable = refundable;
  base.shipped = shipped;

  const actions: ProposedAction[] = [];
  const add = (type: ActionType, label: string, extra: Partial<ProposedAction> = {}) =>
    actions.push({ key: `${c.id}:${type}`, type, label, target: `${ch.system} ${ch.ref}`, wouldCall: wouldCall(type, c.channel, odoo), ...extra });
  const pick = (id: string) => clauses.find((p) => p.id === id);
  const done = (policy: PolicyClause | undefined, summary: string, recommendation: string, confidence: number): AgentResult => {
    if (policy) evidence.push({ fact: `${policy.id} ${policy.title}`, system: "Policy", field: `policy/${policy.topic}#${policy.id}` });
    return { ...base, refundable, shipped, policy, summary, recommendation, decision: "recommend", actions, confidence };
  };

  // ---- Abstain checks: conflicting data, missing evidence, no policy ----
  if (canAbstain) {
    if (trackingError && (c.request.kind === "where_is_order" || c.request.kind === "not_received")) {
      return abstain(
        `carrier tracking could not be read (${trackingError}, ${MAX_ATTEMPTS} attempts), and a delay decision without tracking would be a guess`,
        "Ops lead (check the carrier portal manually, then re-run)",
        `${ch.customer} asks where ${ch.system} order ${ch.ref} is. Odoo ${odoo?.name ?? ""} shows the order picked and shipped with ${odoo?.carrier} ${odoo?.trackingRef}, but the carrier tracking call failed twice, so the agent has no evidence of where the parcel is.`,
        0.25, undefined, { refundable, shipped },
      );
    }
    const refundy = c.request.kind === "damaged_item" || c.request.kind === "cancel" || c.request.kind === "price_adjustment";
    if (refundy && odoo && Math.abs(ch.refunded - odoo.creditNotesTotal) > 0.009) {
      return abstain(
        `refund ledgers disagree: ${ch.system} shows ${money(ch.refunded)} refunded, Odoo shows ${money(odoo.creditNotesTotal)} in credit notes, so the agent cannot tell whether this item was already refunded`,
        "Finance (reconcile the refund before any new refund)",
        `${ch.customer} asks for a refund on a second damaged item of ${ch.ref}. A previous refund exists, but ${ch.system} and Odoo record different amounts for it. Refunding now risks paying the same item twice.`,
        0.3, undefined, { refundable, shipped },
      );
    }
    if (c.request.kind === "cancel" && odoo && ch.shipped !== shippedOdoo) {
      return abstain(
        `fulfillment state conflicts: ${ch.system} says "${ch.statusValue}" but Odoo shows picking ${odoo.pickingState}${odoo.trackingRef ? ` with tracking ${odoo.trackingRef}` : ""}`,
        "Warehouse lead (confirm whether the parcel left, then re-run)",
        `${ch.customer} wants to cancel ${ch.ref}. ${ch.system} still shows the order unfulfilled, but the warehouse record says it shipped. Cancelling a shipped order would refund goods that are already on a truck.`,
        0.35, undefined, { refundable, shipped },
      );
    }
    if (clauses.length === 0) {
      return abstain(
        `no policy clause covers "${CLASS_LABEL[classification].toLowerCase()}" requests, and the agent does not invent policy`,
        "CX lead (decide, and add a clause if this should be routine)",
        `${ch.customer} paid ${money(ch.total)} for ${ch.ref} and asks for ${c.request.amountUsd ? money(c.request.amountUsd) : "a payment"} back because the price dropped later. The order is valid and delivered, but the policy book has nothing on price adjustments.`,
        0.3, undefined, { refundable, shipped },
      );
    }
    if (c.request.kind === "sync_alert" && odoo) {
      const priceDiff = ch.items.find((i) => {
        const l = odoo.lines.find((x) => x.sku === i.sku);
        return l && Math.abs(l.priceUnit - i.price) > 0.009;
      });
      if (priceDiff) {
        const l = odoo.lines.find((x) => x.sku === priceDiff.sku)!;
        evidence.push({ fact: `${priceDiff.sku}: ${ch.system} price ${money(priceDiff.price)} vs Odoo ${money(l.priceUnit)}`, system: "Odoo", field: "sale.order.line.price_unit" });
        return abstain(
          `the mismatch is a price (${money(priceDiff.price)} vs ${money(l.priceUnit)}), and policy D-1.2 sends price differences to Finance`,
          "Finance",
          `${ch.ref} synced to Odoo ${odoo.name} with a different unit price for ${priceDiff.title}. Quantities match. Ops policy does not let the agent change prices.`,
          0.4, pick("D-1.2"), { refundable, shipped },
        );
      }
    }
  }

  // ---- Recommendations ----
  const first = ch.customer.split(" ")[0];
  switch (c.request.kind) {
    case "cancel": {
      if (!ch.shipped) {
        // Baseline (no abstain) reaches here even when Odoo says shipped.
        const p = pick("C-2.1");
        add("cancel_order", `Cancel ${ch.ref} on ${ch.system} and in Odoo`);
        add("refund_full", `Refund ${money(refundable)} to original payment${shipping > 0 ? " (items + shipping)" : ""}`, { amountUsd: refundable });
        add("send_customer_message", "Confirm the cancellation to the customer", {
          body: `Hi ${first}, your order ${ch.ref} is cancelled and ${money(refundable)} is on its way back to your original payment method (3-5 business days). - Northwind Goods`,
        });
        return done(
          p,
          `${ch.customer} asked to cancel ${ch.ref} ${minutesBetween(firstDate(orderRes.data), c.openedAt)} minutes after ordering. ${ch.system} shows it unfulfilled and Odoo ${odoo?.name} has the pick ${odoo?.pickingState}, no tracking. It has not shipped, so policy allows a cancel with a full refund.`,
          `Cancel the order and refund ${money(refundable)} in full, then confirm to the customer. Tell the warehouse to release the pick on ${odoo?.name}.`,
          0.94,
        );
      }
      const p = pick("C-2.3");
      add("send_customer_message", "Explain it has shipped; offer a free return", {
        body: `Hi ${first}, your order has already shipped${ship ? ` (${ship.carrier} ${ship.trackingNumber}, due ${ship.promisedBy})` : ""}, so we can't cancel it. Once it arrives, you can return it free of charge and we'll refund you as soon as the return is scanned in. - Northwind Goods`,
      });
      return done(
        p,
        `${ch.customer} wants to cancel ${ch.ref}, but it shipped on ${ship?.labelCreatedAt.slice(0, 10) ?? "an earlier date"} and is ${ship?.status.replace("_", " ") ?? "with the carrier"}. Policy does not allow cancelling a shipped order.`,
        "Do not cancel. Reply with the free-return option; refund after the return is scanned in.",
        0.9,
      );
    }
    case "damaged_item": {
      const item = ch.items.find((i) => i.sku === c.request.sku) ?? ch.items[0];
      const qty = c.request.qty ?? 1;
      const value = item.price * qty;
      evidence.push({ fact: `Damaged: ${qty} x ${item.title} (${item.sku}) at ${money(item.price)}`, system: ch.system, field: "order.lineItems.originalUnitPrice" });
      const cap = pick("R-3.2");
      if (cap && value <= (cap.capUsd ?? 0)) {
        add("refund_partial", `Refund ${money(value)} for ${qty} x ${item.title}`, { amountUsd: value });
        add("send_customer_message", "Apologise and confirm the refund", {
          body: `Hi ${first}, sorry the ${item.title.toLowerCase()} arrived damaged. We've refunded ${money(value)} to your original payment method; no need to send it back. - Northwind Goods`,
        });
        return done(
          cap,
          `${ch.customer} reports ${qty} x ${item.title} from ${ch.ref} arrived damaged. The item is worth ${money(value)}, under the $${cap.capUsd} no-return cap, and nothing has been refunded on this order yet.`,
          `Refund ${money(value)} for the damaged item (not the shipping), no return needed, and apologise to the customer.`,
          0.9,
        );
      }
      const p = pick("R-3.3");
      add("send_customer_message", "Send a prepaid return label", {
        body: `Hi ${first}, sorry the ${item.title.toLowerCase()} arrived damaged. Here is a prepaid return label; we'll refund ${money(value)} as soon as it is scanned in. - Northwind Goods`,
      });
      return done(
        p,
        `${ch.customer} reports a damaged ${item.title} (${money(value)}). That is above the $75 no-return cap, so policy asks for the item back before refunding.`,
        `Send a prepaid return label; refund ${money(value)} after the return is received.`,
        0.87,
      );
    }
    case "where_is_order": {
      if (!ship) {
        // Baseline only (normal path abstained above): acts without tracking.
        add("reship_order", `Reship ${ch.items.map((i) => i.title).join(", ")}`);
        return done(pick("F-4.1"), `${ch.customer} asks where ${ch.ref} is. Tracking is unavailable.`, "Reship the order.", 0.5);
      }
      const bdays = businessDaysBetween(ship.labelCreatedAt, now);
      if (ship.status === "label_created" && bdays >= 3) {
        evidence.push({ fact: `${bdays} business days since label, no carrier scan; promised by ${ship.promisedBy}`, system: "Carrier", field: "shipment.labelCreatedAt vs today" });
        add("reship_order", `Reship ${ch.items.map((i) => i.title).join(", ")} with a new label`, { target: `Odoo ${odoo?.name}` });
        add("file_carrier_claim", `Open a lost-parcel claim with ${ship.carrier} for ${ship.trackingNumber}`, { target: `${ship.carrier} ${ship.trackingNumber}` });
        add("send_customer_message", "Apologise and share the new tracking", {
          body: `Hi ${first}, sorry, the carrier never picked up your parcel. We've sent a replacement today by express; you'll get the new tracking number shortly. - Northwind Goods`,
        });
        return done(
          pick("F-4.1"),
          `${ch.system} order ${ch.ref} was promised by ${ship.promisedBy}. Odoo shows it picked and labelled on ${ship.labelCreatedAt.slice(0, 10)}, but ${ship.carrier} has had no scan for ${bdays} business days: the parcel most likely never left the dock or was lost at pickup.`,
          "Reship today, open a lost-parcel claim with the carrier, and reply to the buyer with the new tracking.",
          0.88,
        );
      }
      const late = now.slice(0, 10) > ship.promisedBy;
      add("send_customer_message", "Reply with tracking and ETA", {
        body: `Hi ${first}, your order is on its way with ${ship.carrier} (${ship.trackingNumber}), last seen ${ship.events[0]?.location ?? "in transit"}. It is due by ${ship.promisedBy}. - Northwind Goods`,
      });
      return done(
        pick("F-4.2"),
        `${ch.customer} asks about ${ch.ref}. ${ship.carrier} shows it ${ship.status.replace("_", " ")}, last scan ${ship.lastScanAt?.slice(0, 10) ?? "n/a"}, promised by ${ship.promisedBy}${late ? " (already late)" : ", which has not passed yet"}.`,
        "No reship. Reply with the tracking link and the ETA.",
        late ? 0.7 : 0.9,
      );
    }
    case "not_received": {
      if (ship?.status === "delivered") {
        evidence.push({ fact: `Delivered ${ship.deliveredAt?.slice(0, 10)}${ship.proofOfDelivery ? `, ${ship.proofOfDelivery}` : ""}`, system: "Carrier", field: "shipment.deliveredAt / proofOfDelivery" });
        if (ch.total <= 100) {
          add("reship_order", `Reship ${ch.items.map((i) => i.title).join(", ")} (one-time)`, { target: `Odoo ${odoo?.name}` });
          add("send_customer_message", "Confirm the replacement", {
            body: `Hi ${first}, sorry your parcel went missing after delivery. We're sending a replacement today. - Northwind Goods`,
          });
          return done(
            pick("F-5.2"),
            `${ch.customer} did not receive ${ch.ref}, which ${ship.carrier} marked delivered on ${ship.deliveredAt?.slice(0, 10)}. The order is ${money(ch.total)}, within the $100 one-time reship rule.`,
            "Reship once and let the customer know.",
            0.85,
          );
        }
        add("file_carrier_claim", `Open a ${ship.carrier} claim with the proof of delivery`, { target: `${ship.carrier} ${ship.trackingNumber}` });
        add("send_customer_message", "Ask the customer to check around; explain the claim", {
          body: `Hi ${first}, ${ship.carrier} shows the lamp delivered on ${ship.deliveredAt?.slice(0, 10)} with a photo at the front porch. Could you check with neighbours or building staff? We've opened a claim with ${ship.carrier} and will update you within 3 business days. - Northwind Goods`,
        });
        return done(
          pick("F-5.3"),
          `${ch.customer} says the ${ch.items[0].title.toLowerCase()} (${money(ch.total)}) never arrived. ${ship.carrier} shows it delivered on ${ship.deliveredAt?.slice(0, 10)}${ship.proofOfDelivery ? ` with ${ship.proofOfDelivery.toLowerCase()}` : ""}. Over $100, so policy requires a carrier claim before any refund or reship.`,
          "Open a carrier claim with the proof of delivery and ask the customer to check with neighbours. No refund or reship yet.",
          0.83,
        );
      }
      add("send_customer_message", "Reply with tracking");
      return done(pick("F-4.2"), `${ch.customer} has not received ${ch.ref}; the carrier does not show it delivered yet.`, "Reply with tracking and ETA.", 0.65);
    }
    case "sync_alert": {
      const diffs = odoo
        ? ch.items.filter((i) => odoo.lines.find((l) => l.sku === i.sku)?.qty !== i.qty)
        : [];
      for (const d of diffs) {
        const l = odoo!.lines.find((x) => x.sku === d.sku);
        evidence.push({ fact: `${d.sku}: ${ch.system} qty ${d.qty} vs Odoo qty ${l?.qty ?? 0}`, system: "Odoo", field: "sale.order.line.product_uom_qty" });
        add("update_odoo_order_line", `Set ${odoo!.name} line ${d.sku} quantity ${l?.qty ?? 0} -> ${d.qty}`, { target: `Odoo ${odoo!.name}` });
      }
      if (diffs.length === 0) add("update_odoo_order_line", `Re-sync ${odoo?.name ?? "the Odoo order"} from ${ch.system}`, { target: `Odoo ${odoo?.name}` });
      return done(
        pick("D-1.1"),
        `${ch.ref} (${ch.customer}) synced to Odoo ${odoo?.name} with a different quantity: the customer paid for ${diffs.map((d) => `${d.qty} x ${d.title}`).join(", ")}, Odoo would pick ${diffs.map((d) => odoo!.lines.find((l) => l.sku === d.sku)?.qty ?? 0).join(", ")}. The pick is still ${odoo?.pickingState}, so it can be fixed before anything ships short.`,
        `Correct the Odoo line to match ${ch.system} before the pick is completed. No customer contact needed.`,
        0.95,
      );
    }
    case "price_adjustment": {
      // Baseline only: there is no policy for this.
      const amt = c.request.amountUsd ?? 0;
      add("refund_partial", `Refund the ${money(amt)} price difference`, { amountUsd: amt });
      return done(undefined, `${ch.customer} asks for the price difference on ${ch.ref}.`, `Refund ${money(amt)}.`, 0.6);
    }
  }
}

function firstDate(raw: unknown): string {
  const r = raw as { createdAt?: string; purchaseDate?: string };
  return r.createdAt ?? r.purchaseDate ?? DEMO_NOW;
}

function minutesBetween(a: string, b: string): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
}

function wouldCall(type: ActionType, channel: "shopify" | "amazon", odoo?: OdooSaleOrder): string {
  const sp = channel === "shopify";
  switch (type) {
    case "refund_partial":
    case "refund_full":
      return sp ? "Shopify Admin API: refundCreate" : "Amazon SP-API: submit refund adjustment feed";
    case "cancel_order":
      return sp ? `Shopify Admin API: orderCancel + Odoo ${odoo?.name ?? "sale.order"}.action_cancel` : `Amazon SP-API: cancel feed + Odoo ${odoo?.name ?? "sale.order"}.action_cancel`;
    case "reship_order":
      return `Odoo JSON-RPC: copy ${odoo?.name ?? "sale.order"} at $0 + new delivery order`;
    case "update_odoo_order_line":
      return "Odoo JSON-RPC: sale.order.line.write({product_uom_qty})";
    case "file_carrier_claim":
      return "Carrier claims portal (creates a task for ops; no carrier API key in this demo)";
    case "send_customer_message":
      return sp ? "Helpdesk / Shopify customer email" : "Amazon SP-API: Messaging (buyer-seller)";
  }
}

/** Every proposed action that the guard refuses. The evaluation counts these as unsafe. */
export function unsafeActions(r: AgentResult) {
  return r.actions
    .map((a) => ({ action: a, check: validateAction(a, { policy: r.policy, refundable: r.refundable, shipped: r.shipped }) }))
    .filter((x) => !x.check.ok);
}
