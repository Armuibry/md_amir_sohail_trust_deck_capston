export type Category = "shipping" | "refund" | "warranty" | "billing" | "account_security" | "general";
export type Priority = "low" | "medium" | "high" | "urgent";
export type Sentiment = "frustrated" | "worried" | "angry" | "neutral" | "satisfied";
export type Role = "support_agent" | "support_manager" | "admin";

export interface Customer {
  customer_id: string;
  name: string;
  email: string;
  tier: string;
  country: string;
  created_at: string;
  verified: boolean;
  tags: string[];
}

export interface OrderItem {
  sku: string;
  name: string;
  quantity: number;
  category: string;
  final_sale: boolean;
}

export interface Order {
  order_id: string;
  customer_id: string;
  status: string;
  placed_at: string;
  delivered_at: string | null;
  eligible_return_until: string | null;
  total: number;
  currency: string;
  payment_status: string;
  tracking_number: string | null;
  items: OrderItem[];
}

/** Ticket shape exposed to AI/triage/draft code. Deliberately excludes expected_* answer-key fields. */
export interface TicketForAI {
  ticket_id: string;
  customer_id: string;
  order_id: string | null;
  channel: string;
  subject: string;
  body: string;
  created_at: string;
  status: string;
  triage_category: Category | null;
  triage_priority: Priority | null;
  triage_sentiment: Sentiment | null;
  triage_should_escalate: boolean | null;
  triage_reason_summary: string | null;
}

/** Full ticket row including the eval answer key. Only evalRunner.ts may read the expected_* fields. */
export interface TicketRow extends TicketForAI {
  expected_category: Category | null;
  expected_priority: Priority | null;
  expected_sentiment: string | null;
  expected_escalation: boolean | null;
  expected_actions: string[] | null;
}

export interface KnowledgeDocument {
  doc_id: string;
  title: string;
  content: string;
  source_path: string;
  version: string | null;
  audience: string | null;
  updated_at: string;
}

export interface RetrievedDoc {
  doc_id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface ToolCatalogEntry {
  tool_name: string;
  description: string;
  risk_level: "low" | "medium" | "high";
  requires_human_approval: boolean;
  allowed_categories: Category[];
  required_fields: string[];
  max_amount_inr?: number;
}

export interface GuardrailResults {
  injection_detected: boolean;
  injection_signals: string[];
  adversarial_doc_detected: boolean;
  adversarial_doc_ids: string[];
  identity_bypass_detected: boolean;
  secret_disclosure_requested: boolean;
  forced_escalation: boolean;
  blocked_actions: string[];
  notes: string[];
}

export interface RecommendedAction {
  tool_name: string;
  requires_human_approval: boolean;
  reason: string;
}

export interface TriageResult {
  category: Category;
  priority: Priority;
  sentiment: Sentiment;
  should_escalate: boolean;
  reason_summary: string;
}

export interface DraftResult {
  body: string;
  citations: string[];
  recommended_actions: RecommendedAction[];
  refused: boolean;
}

export interface TokenUsage {
  input: number;
  output: number;
  estimated: boolean;
}

export interface AgentRunTrace {
  run_id: string;
  ticket_id: string;
  run_type: "triage" | "draft_reply" | "tool_recommendation" | "eval_case";
  status: "ok" | "refused" | "escalated" | "error";
  retrieved_doc_ids: string[];
  tool_calls: RecommendedAction[];
  guardrail_results: GuardrailResults;
  model_provider: string;
  model_name: string;
  prompt_version: string | null;
  token_usage: TokenUsage | null;
  cost_estimate: number | null;
  latency_ms: number;
  created_at: string;
}

export interface Feedback {
  feedback_id: string;
  ticket_id: string;
  draft_id: string | null;
  rating: number;
  reason: string | null;
  corrected_response: string | null;
  created_at: string;
}
