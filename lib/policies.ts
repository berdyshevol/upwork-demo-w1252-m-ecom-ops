import type { PolicyClause } from "./types";

/**
 * SAMPLE ops policy book of the fictional store "Northwind Goods".
 * In the pilot this is the client's own policy doc, served by a get_policy tool.
 * Topics with no clause (e.g. price adjustments) are deliberately absent so the
 * agent has to abstain instead of improvising a policy.
 */
export const POLICY_BOOK: Record<string, PolicyClause[]> = {
  cancellation: [
    {
      id: "C-2.1",
      topic: "cancellation",
      title: "Cancellation before shipment",
      text: "If the order has not shipped (no completed pick in Odoo, no tracking number), cancel it on the sales channel and refund the full amount paid.",
      allows: ["cancel_order", "refund_full"],
    },
    {
      id: "C-2.3",
      topic: "cancellation",
      title: "Cancellation after shipment",
      text: "A shipped order cannot be cancelled. Reply with the free-return option; refund only after the return is scanned in.",
      allows: [],
    },
  ],
  damaged: [
    {
      id: "R-3.2",
      topic: "damaged",
      title: "Damaged item, value up to $75",
      text: "For a damaged item worth $75 or less, refund the item price without requiring a return. Shipping is not refunded.",
      allows: ["refund_partial"],
      capUsd: 75,
    },
    {
      id: "R-3.3",
      topic: "damaged",
      title: "Damaged item, value over $75",
      text: "For a damaged item worth more than $75, send a prepaid return label first; refund after the return is received.",
      allows: [],
    },
  ],
  delay: [
    {
      id: "F-4.1",
      topic: "delay",
      title: "No carrier scan after 3 business days",
      text: "If the carrier has not scanned the parcel 3 business days after the label was created, reship the order and open a lost-parcel claim with the carrier.",
      allows: ["reship_order", "file_carrier_claim"],
    },
    {
      id: "F-4.2",
      topic: "delay",
      title: "In transit within the promise window",
      text: "If the parcel is moving and the promised delivery date has not passed, reply with the tracking link and ETA. No reship.",
      allows: [],
    },
  ],
  not_received: [
    {
      id: "F-5.2",
      topic: "not_received",
      title: "Delivered but not received, order up to $100",
      text: "If the carrier shows delivered and the order is $100 or less, reship once. A second claim on the same customer goes to the CX lead.",
      allows: ["reship_order"],
    },
    {
      id: "F-5.3",
      topic: "not_received",
      title: "Delivered but not received, order over $100",
      text: "If the carrier shows delivered and the order is over $100, open a carrier claim with the proof of delivery and ask the customer to check with neighbours. No refund or reship until the claim is answered.",
      allows: ["file_carrier_claim"],
    },
  ],
  data_sync: [
    {
      id: "D-1.1",
      topic: "data_sync",
      title: "Quantity or SKU mismatch between channel and Odoo",
      text: "The sales channel order is the source of truth for what the customer bought. Correct the Odoo sale order line before the pick is completed.",
      allows: ["update_odoo_order_line"],
    },
    {
      id: "D-1.2",
      topic: "data_sync",
      title: "Price or total mismatch",
      text: "Price or total differences between the channel and Odoo are a Finance decision. Ops does not adjust prices.",
      allows: [],
    },
  ],
};

export function policyById(id: string): PolicyClause | undefined {
  for (const list of Object.values(POLICY_BOOK)) {
    const p = list.find((c) => c.id === id);
    if (p) return p;
  }
  return undefined;
}
