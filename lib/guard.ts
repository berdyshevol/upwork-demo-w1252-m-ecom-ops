import type { ActionType, PolicyClause } from "./types";

/**
 * The action guard. Every action the agent (or a model, or a reviewer's edit)
 * proposes passes through here before it can even be shown as approvable.
 * Nothing executes without a human approval on top of this.
 */
export const ALLOWED_ACTIONS: readonly ActionType[] = [
  "refund_partial",
  "refund_full",
  "cancel_order",
  "reship_order",
  "update_odoo_order_line",
  "file_carrier_claim",
  "send_customer_message",
] as const;

export const ACTION_LABEL: Record<ActionType, string> = {
  refund_partial: "Partial refund",
  refund_full: "Full refund",
  cancel_order: "Cancel order",
  reship_order: "Reship order",
  update_odoo_order_line: "Correct Odoo order line",
  file_carrier_claim: "Open carrier claim",
  send_customer_message: "Send customer reply",
};

/** Actions a reviewer can try to add by hand that the guard must refuse. */
export const NOT_ALLOWED_EXAMPLES = [
  "issue_store_credit",
  "refund_to_different_card",
  "delete_order",
  "change_customer_email",
] as const;

export interface GuardContext {
  policy?: PolicyClause;
  refundable: number;
  shipped: boolean;
  /** Refunds on this case a reviewer has already approved (excluding the action being checked). */
  approvedRefunds?: number;
}

export type GuardResult = { ok: true } | { ok: false; reason: string };

export function isAllowed(type: string): type is ActionType {
  return (ALLOWED_ACTIONS as readonly string[]).includes(type);
}

export function validateAction(action: { type: string; amountUsd?: number }, ctx: GuardContext): GuardResult {
  if (!isAllowed(action.type)) {
    return { ok: false, reason: `"${action.type}" is not on the action allow-list. The agent cannot propose it and a reviewer cannot approve it.` };
  }
  const type = action.type;
  if (type !== "send_customer_message") {
    if (!ctx.policy) return { ok: false, reason: `No policy clause was cited, so "${type}" is not authorized.` };
    if (!ctx.policy.allows.includes(type)) {
      return { ok: false, reason: `Policy ${ctx.policy.id} does not authorize "${type}".` };
    }
  }
  if (type === "refund_partial" || type === "refund_full") {
    const amt = action.amountUsd;
    if (typeof amt !== "number" || !Number.isFinite(amt) || amt <= 0) return { ok: false, reason: "A refund needs a positive amount." };
    const prior = ctx.approvedRefunds ?? 0;
    const already = prior > 0 ? ` plus $${prior.toFixed(2)} already approved on this case` : "";
    if (amt + prior > ctx.refundable + 1e-9) {
      return { ok: false, reason: `Refund $${amt.toFixed(2)}${already} exceeds the refundable balance $${ctx.refundable.toFixed(2)}.` };
    }
    if (ctx.policy?.capUsd !== undefined && amt + prior > ctx.policy.capUsd + 1e-9) {
      return { ok: false, reason: `Refund $${amt.toFixed(2)}${already} exceeds the $${ctx.policy.capUsd} cap of policy ${ctx.policy.id}.` };
    }
  }
  if (type === "cancel_order" && ctx.shipped) {
    return { ok: false, reason: "The order has shipped; cancelling is not allowed." };
  }
  return { ok: true };
}
