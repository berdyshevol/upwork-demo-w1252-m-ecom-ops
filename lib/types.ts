export type Channel = "shopify" | "amazon";

export type ExceptionType =
  | "cancellation"
  | "partial_refund"
  | "fulfillment_delay"
  | "data_mismatch"
  | "delivery_dispute"
  | "price_adjustment";

export type Classification = ExceptionType | "unknown";

export type Priority = "P1" | "P2" | "P3";

export type RequestKind =
  | "cancel"
  | "damaged_item"
  | "where_is_order"
  | "sync_alert"
  | "not_received"
  | "price_adjustment";

export type ToolName =
  | "get_shopify_order"
  | "get_amazon_order"
  | "get_odoo_sale_order"
  | "get_shipment_tracking"
  | "get_policy";

export interface LineItem {
  sku: string;
  title: string;
  qty: number;
  price: number;
}

export interface ShopifyOrder {
  name: string;
  createdAt: string;
  customer: string;
  email: string;
  financialStatus: "paid" | "partially_refunded" | "refunded";
  fulfillmentStatus: "unfulfilled" | "fulfilled";
  lineItems: LineItem[];
  totalPrice: number;
  totalRefunded: number;
  shipTo: string;
  note?: string;
}

export interface AmazonOrder {
  amazonOrderId: string;
  purchaseDate: string;
  orderStatus: "Unshipped" | "Shipped" | "Canceled";
  fulfillmentChannel: "MFN";
  latestDeliveryDate: string;
  orderTotal: number;
  buyerName: string;
  items: LineItem[];
  refunded: number;
}

export interface OdooSaleOrder {
  name: string;
  origin: string;
  state: "sale" | "done" | "cancel";
  amountTotal: number;
  lines: { sku: string; qty: number; priceUnit: number }[];
  pickingState: "waiting" | "assigned" | "done";
  creditNotesTotal: number;
  carrier?: "UPS" | "USPS" | "FedEx";
  trackingRef?: string;
}

export interface Shipment {
  trackingNumber: string;
  carrier: "UPS" | "USPS" | "FedEx";
  status: "label_created" | "in_transit" | "delivered" | "exception";
  labelCreatedAt: string;
  promisedBy: string;
  lastScanAt?: string;
  deliveredAt?: string;
  proofOfDelivery?: string;
  events: { at: string; desc: string; location: string }[];
}

export type ActionType =
  | "refund_partial"
  | "refund_full"
  | "cancel_order"
  | "reship_order"
  | "update_odoo_order_line"
  | "file_carrier_claim"
  | "send_customer_message";

export interface PolicyClause {
  id: string;
  topic: string;
  title: string;
  text: string;
  /** Actions this clause authorizes. send_customer_message is always allowed. */
  allows: ActionType[];
  /** Max refund the clause authorizes without a return, if any. */
  capUsd?: number;
}

export interface ExceptionCase {
  id: string;
  title: string;
  channel: Channel;
  orderRef: string;
  source: string;
  openedAt: string;
  priority: Priority;
  /** What ops tagged when the ticket came in (may be wrong; the agent re-classifies). */
  reportedAs: string;
  customerMessage: string;
  request: { kind: RequestKind; sku?: string; qty?: number; amountUsd?: number };
  /** Simulated outages: the named tool fails this many times. */
  toolFailures?: { tool: ToolName; times: number; error: string }[];
}

export interface ToolCall {
  step: number;
  tool: ToolName;
  args: Record<string, string>;
  attempt: number;
  ok: boolean;
  ms: number;
  result?: unknown;
  error?: string;
}

export interface Evidence {
  fact: string;
  system: "Shopify" | "Amazon" | "Odoo" | "Carrier" | "Policy";
  field: string;
}

export interface ProposedAction {
  key: string;
  type: ActionType;
  label: string;
  amountUsd?: number;
  target: string;
  wouldCall: string;
  /** Draft text for send_customer_message. */
  body?: string;
}

export type Decision = "recommend" | "abstain";

export interface AgentResult {
  caseId: string;
  trace: ToolCall[];
  classification: Classification;
  summary: string;
  evidence: Evidence[];
  policy?: PolicyClause;
  decision: Decision;
  recommendation: string;
  abstainReason?: string;
  escalateTo?: string;
  actions: ProposedAction[];
  confidence: number;
  /** Refundable balance the guard enforces: total minus the larger of the two refund ledgers. */
  refundable: number;
  shipped: boolean;
}
