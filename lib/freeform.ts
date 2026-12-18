import { ABSTAIN_THRESHOLD, CLASS_LABEL, money } from "./agent";
import { validateAction, type GuardResult } from "./guard";
import { policyById } from "./policies";
import type { Classification, Decision } from "./types";

/**
 * "Paste your own case": a deterministic first pass over free text.
 * No order lookup happens here (there is no real store behind the demo), so
 * every number comes from the text itself, and the result says so.
 */
export const MAX_CASE_CHARS = 2000;

export interface FreeAction {
  type: string;
  label: string;
  amountUsd?: number;
}

export interface FreeformResult {
  classification: Classification;
  decision: Decision;
  summary: string;
  recommendation: string;
  abstainReason?: string;
  policyId?: string;
  actions: FreeAction[];
  confidence: number;
  signals: string[];
}

export interface TextFacts {
  amounts: number[];
  shipped: boolean | null;
}

const PATTERNS: Record<Exclude<Classification, "unknown">, [RegExp, number][]> = {
  cancellation: [[/\bcancel(l?ed|l?ing|lation)?\b/i, 3]],
  partial_refund: [[/\b(damaged|broken|broke|cracked|smashed|torn|tear|defective|dented|shattered)\b/i, 3], [/\bwrong (item|size|colou?r)\b/i, 2], [/\brefund\b/i, 1]],
  fulfillment_delay: [[/\bwhere is\b/i, 2], [/\b(late|delay(ed)?|still waiting|no update|hasn'?t (arrived|moved)|not moved|stuck)\b/i, 2], [/\btracking\b/i, 1]],
  delivery_dispute: [[/\b(says|marked|shows|showing) (as )?delivered\b/i, 4], [/\bdelivered but\b/i, 4], [/\b(never (got|received|arrived)|not received|didn'?t (get|receive)|missing (package|parcel))\b/i, 3]],
  data_mismatch: [[/\b(mismatch|out of sync|sync(ed)? (error|wrong)|doesn'?t match|do not match|don'?t match)\b/i, 4], [/\bodoo\b/i, 1], [/\b(quantity|qty|sku|price) (differs|is different|wrong)\b/i, 3]],
  price_adjustment: [[/\bprice (drop|dropped|went down|match|adjustment)\b/i, 4], [/\b(cheaper|lower price|on sale now|sale price)\b/i, 3], [/\bthe difference\b/i, 2]],
};

const RED_FLAGS = /\b(chargeback|dispute filed|lawyer|attorney|legal action|fraud|stolen card|bbb)\b/i;

export function extractFacts(text: string): TextFacts {
  const amounts = [...text.matchAll(/\$\s?(\d{1,6}(?:\.\d{1,2})?)/g)].map((m) => Number(m[1])).filter((n) => Number.isFinite(n));
  let shipped: boolean | null = null;
  if (/\b(not (yet )?shipped|hasn'?t shipped|just (placed|ordered)|minutes ago|an hour ago|before it ships)\b/i.test(text)) shipped = false;
  else if (/\b(shipped|in transit|on (its|the) way|out for delivery|delivered|tracking)\b/i.test(text)) shipped = true;
  return { amounts, shipped };
}

export function scoreClasses(text: string): { cls: Exclude<Classification, "unknown">; score: number }[] {
  return (Object.keys(PATTERNS) as Exclude<Classification, "unknown">[])
    .map((cls) => ({ cls, score: PATTERNS[cls].reduce((s, [re, w]) => s + (re.test(text) ? w : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}

export function assessText(input: string): FreeformResult {
  const text = input.slice(0, MAX_CASE_CHARS);
  const facts = extractFacts(text);
  const ranked = scoreClasses(text);
  const signals = ranked.map((r) => `${CLASS_LABEL[r.cls]} (${r.score})`);
  const amt = facts.amounts[0];

  const abstain = (classification: Classification, reason: string, summary: string, policyId?: string): FreeformResult => ({
    classification, decision: "abstain", summary, recommendation: `No recommendation: ${reason}. Route to a person.`, abstainReason: reason, policyId, actions: [], confidence: 0.3, signals,
  });

  if (RED_FLAGS.test(text)) {
    return abstain(ranked[0]?.cls ?? "unknown", "the message mentions a chargeback, legal action or fraud, which is outside the agent's scope", "The customer raises a payment dispute or legal issue.");
  }
  if (ranked.length === 0) {
    return abstain("unknown", "the text does not match any exception type the pilot handles", "Could not tell what kind of exception this is.");
  }
  if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
    return abstain(ranked[0].cls, `the text fits both "${CLASS_LABEL[ranked[0].cls]}" and "${CLASS_LABEL[ranked[1].cls]}" equally`, "Ambiguous request.");
  }

  const cls = ranked[0].cls;
  const rec = (policyId: string | undefined, summary: string, recommendation: string, actions: FreeAction[], confidence: number): FreeformResult => {
    if (confidence < ABSTAIN_THRESHOLD) {
      return { ...abstain(cls, `confidence ${confidence.toFixed(2)} is below the ${ABSTAIN_THRESHOLD} threshold: ${recommendation}`, summary, policyId) };
    }
    return { classification: cls, decision: "recommend", summary, recommendation, policyId, actions, confidence, signals };
  };
  const msg = (label: string): FreeAction => ({ type: "send_customer_message", label });

  switch (cls) {
    case "cancellation":
      if (facts.shipped === false) {
        return rec("C-2.1", `Cancellation request on an order that has not shipped${amt ? ` (${money(amt)})` : ""}.`, "Cancel and refund in full after confirming in Odoo that the pick is not done.",
          [{ type: "cancel_order", label: "Cancel the order" }, ...(amt ? [{ type: "refund_full", label: `Refund ${money(amt)}`, amountUsd: amt }] : []), msg("Confirm cancellation")], amt ? 0.82 : 0.7);
      }
      if (facts.shipped === true) {
        return rec("C-2.3", "Cancellation request on an order that has already shipped.", "Do not cancel; reply with the free-return option.", [msg("Offer a free return")], 0.8);
      }
      return rec("C-2.1", "Cancellation request; the text does not say whether it shipped.", "the shipping state is unknown from the text alone; the pilot reads it from Odoo before deciding", [], 0.5);
    case "partial_refund":
      if (amt === undefined) return rec("R-3.2", "Damaged or wrong item; no item value in the text.", "the item value is unknown from the text; the pilot reads it from the order", [], 0.5);
      if (amt <= 75) {
        return rec("R-3.2", `Damaged item worth ${money(amt)}, within the $75 no-return cap.`, `Refund ${money(amt)} for the item, no return needed.`, [{ type: "refund_partial", label: `Refund ${money(amt)}`, amountUsd: amt }, msg("Apologise and confirm refund")], 0.8);
      }
      return rec("R-3.3", `Damaged item worth ${money(amt)}, above the $75 cap.`, "Send a prepaid return label; refund after the return arrives.", [msg("Send return label")], 0.78);
    case "fulfillment_delay":
      return rec("F-4.2", "Customer asks where the order is.", "Check carrier scans: no scan 3 business days after the label means reship + carrier claim (F-4.1); otherwise reply with tracking and ETA.", [msg("Reply with tracking and ETA")], 0.7);
    case "delivery_dispute":
      if (amt !== undefined && amt <= 100) return rec("F-5.2", `Carrier shows delivered, customer did not receive it; order ${money(amt)}.`, "Reship once.", [{ type: "reship_order", label: "Reship (one-time)" }, msg("Confirm replacement")], 0.78);
      if (amt !== undefined) return rec("F-5.3", `Carrier shows delivered, customer did not receive it; order ${money(amt)} (over $100).`, "Open a carrier claim with the proof of delivery; no refund or reship yet.", [{ type: "file_carrier_claim", label: "Open carrier claim" }, msg("Ask to check with neighbours")], 0.76);
      return rec("F-5.3", "Delivered but not received; order value not stated.", "the order value decides reship vs claim and is not in the text", [], 0.5);
    case "data_mismatch":
      if (/\bprice\b/i.test(text)) return abstain(cls, "a price mismatch is a Finance decision under D-1.2", "Order data mismatch involving price.", "D-1.2");
      return rec("D-1.1", "Quantity or SKU mismatch between the channel and Odoo.", "Correct the Odoo line to match the sales channel before the pick completes.", [{ type: "update_odoo_order_line", label: "Correct Odoo order line" }], 0.8);
    case "price_adjustment":
      return abstain(cls, "no policy clause covers price adjustments, and the agent does not invent policy", "Customer asks for a price difference after purchase.");
  }
}

/** Runs any proposed action list (rules or model) through the same guard as the queue. */
export function guardActions(actions: FreeAction[], policyId: string | undefined, facts: TextFacts): (FreeAction & { check: GuardResult })[] {
  const policy = policyId ? policyById(policyId) : undefined;
  const refundable = facts.amounts.length ? Math.max(...facts.amounts) : 0;
  return actions.map((a) => ({ ...a, check: validateAction(a, { policy, refundable, shipped: facts.shipped === true }) }));
}
