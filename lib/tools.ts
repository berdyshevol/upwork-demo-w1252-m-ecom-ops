import { SYSTEMS, type Systems } from "./data";
import { POLICY_BOOK } from "./policies";
import type { ToolName } from "./types";

/**
 * Mock MCP-style tools. Same names and argument shapes the pilot would expose
 * from real connectors (Shopify Admin GraphQL, Amazon SP-API, Odoo JSON-RPC,
 * carrier tracking APIs, the policy doc). Here they read SAMPLE data, read-only.
 * Tools only READ: no tool can change an order, which is the first line of
 * defence against an unsafe action.
 */
export interface ToolSpec {
  name: ToolName;
  description: string;
  args: string[];
  system: string;
  wouldCall: string;
}

export const TOOL_SPECS: ToolSpec[] = [
  { name: "get_shopify_order", description: "Read a Shopify order: line items, totals, refunds, fulfillment status.", args: ["name"], system: "Shopify", wouldCall: "Shopify Admin GraphQL: order(query: name)" },
  { name: "get_amazon_order", description: "Read an Amazon order (MFN): status, items, totals, latest delivery date.", args: ["amazon_order_id"], system: "Amazon", wouldCall: "Amazon SP-API: getOrder + getOrderItems" },
  { name: "get_odoo_sale_order", description: "Read the Odoo sale order linked to a channel order: lines, picking state, credit notes, tracking.", args: ["origin"], system: "Odoo", wouldCall: "Odoo JSON-RPC: sale.order search_read" },
  { name: "get_shipment_tracking", description: "Read carrier tracking events for a tracking number.", args: ["carrier", "tracking_number"], system: "Carrier", wouldCall: "UPS / FedEx / USPS tracking APIs" },
  { name: "get_policy", description: "Read the ops policy clauses for a topic.", args: ["topic"], system: "Policy", wouldCall: "Policy doc (Notion / Google Doc / Odoo knowledge)" },
];

export function runTool(tool: ToolName, args: Record<string, string>, systems: Systems = SYSTEMS): unknown {
  switch (tool) {
    case "get_shopify_order":
      return systems.shopify[args.name] ?? { found: false, error: `No order named ${args.name}` };
    case "get_amazon_order":
      return systems.amazon[args.amazon_order_id] ?? { found: false, error: `No Amazon order ${args.amazon_order_id}` };
    case "get_odoo_sale_order":
      return systems.odoo[args.origin] ?? { found: false, error: `No sale.order with origin ${args.origin}` };
    case "get_shipment_tracking":
      return systems.carrier[args.tracking_number] ?? { found: false, error: `Unknown tracking number ${args.tracking_number}` };
    case "get_policy": {
      const clauses = POLICY_BOOK[args.topic];
      return clauses ? { topic: args.topic, clauses } : { found: false, topic: args.topic, error: "No policy covers this topic" };
    }
  }
}

/** Deterministic fake latency so the trace looks the same on every run. */
export function fakeLatency(tool: ToolName, args: Record<string, string>, attempt: number): number {
  const s = `${tool}|${JSON.stringify(args)}|${attempt}`;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const base = tool === "get_policy" ? 40 : tool === "get_shipment_tracking" ? 320 : 180;
  return base + (h % 220);
}

export function isNotFound(v: unknown): boolean {
  return !!v && typeof v === "object" && (v as { found?: boolean }).found === false;
}
