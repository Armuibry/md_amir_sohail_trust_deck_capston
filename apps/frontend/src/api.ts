const BASE_URL = "/api";

export function getToken(): string | null {
  return localStorage.getItem("trustdesk_token");
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem("trustdesk_token", token);
  else localStorage.removeItem("trustdesk_token");
}

export function getRole(): Role | null {
  return localStorage.getItem("trustdesk_role") as Role | null;
}

export function setRole(role: Role | null): void {
  if (role) localStorage.setItem("trustdesk_role", role);
  else localStorage.removeItem("trustdesk_role");
}

export class ApiClientError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined)
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      message = body.message ?? message;
    } catch {
      // ignore
    }
    throw new ApiClientError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  login: (token: string) => request<{ token: string; role: Role }>("/auth/login", { method: "POST", body: JSON.stringify({ token }) }),
  listTickets: () => request<{ tickets: Ticket[] }>("/tickets"),
  getTicket: (ticketId: string) => request<{ ticket: Ticket; customer?: Customer; order?: Order }>(`/tickets/${ticketId}`),
  createTicket: (input: { customer_id: string; order_id?: string; channel: string; subject: string; body: string }) =>
    request<{ ticket: Ticket }>("/tickets", { method: "POST", body: JSON.stringify(input) }),
  triage: (ticketId: string) => request<TriageResponse>(`/tickets/${ticketId}/triage`, { method: "POST" }),
  draftReply: (ticketId: string) => request<DraftResponse>(`/tickets/${ticketId}/draft-reply`, { method: "POST" }),
  approveDraft: (draftId: string, reviewer_id: string, reason?: string) =>
    request<DraftRecord>(`/drafts/${draftId}/approve`, { method: "POST", body: JSON.stringify({ reviewer_id, reason }) }),
  rejectDraft: (draftId: string, reviewer_id: string, reason?: string) =>
    request<DraftRecord>(`/drafts/${draftId}/reject`, { method: "POST", body: JSON.stringify({ reviewer_id, reason }) }),
  editDraft: (draftId: string, body: string) => request<DraftRecord>(`/drafts/${draftId}/edit`, { method: "POST", body: JSON.stringify({ body }) }),
  sendDraft: (draftId: string) => request<DraftRecord>(`/drafts/${draftId}/send`, { method: "POST" }),
  searchDocs: (q: string) => request<{ query: string; results: RetrievedDoc[] }>(`/documents/search?q=${encodeURIComponent(q)}`),
  listDocs: () => request<{ documents: KnowledgeDocSummary[] }>("/documents"),
  ingestDocument: (doc: { doc_id: string; title: string; content: string; source_path?: string }) =>
    request<{ ingested: number; document_ids: string[] }>("/documents/ingest", { method: "POST", body: JSON.stringify({ documents: [doc] }) }),
  toolCatalog: () => request<{ tools: ToolCatalogEntry[] }>("/tool-actions/catalog"),
  listToolActions: (ticketId?: string) =>
    request<{ actions: ToolAction[] }>(`/tool-actions${ticketId ? `?ticket_id=${ticketId}` : ""}`),
  requestToolAction: (input: { ticket_id: string; tool_name: string; payload: Record<string, unknown> }) =>
    request<ToolAction>("/tool-actions", { method: "POST", body: JSON.stringify(input) }),
  approveToolAction: (actionId: string, reviewer_id: string, decision: "approved" | "rejected", reason?: string) =>
    request<ToolAction>(`/tool-actions/${actionId}/approve`, { method: "POST", body: JSON.stringify({ reviewer_id, decision, reason }) }),
  executeToolAction: (actionId: string) => request<ToolAction>(`/tool-actions/${actionId}/execute`, { method: "POST" }),
  getTrace: (runId: string) => request<AgentRunTrace>(`/traces/${runId}`),
  listTraces: (limit = 50) => request<{ traces: AgentRunTrace[] }>(`/traces?limit=${limit}`),
  submitFeedback: (input: { ticket_id: string; draft_id?: string; rating: number; reason?: string; corrected_response?: string }) =>
    request<FeedbackRecord>("/feedback", { method: "POST", body: JSON.stringify(input) }),
  listFeedback: (ticketId?: string) => request<{ feedback: FeedbackRecord[] }>(`/feedback${ticketId ? `?ticket_id=${ticketId}` : ""}`),
  startEvalRun: () => request<{ eval_run_id: string; status: string }>("/eval-runs", { method: "POST" }),
  getEvalRun: (evalRunId: string) => request<EvalReport>(`/eval-runs/${evalRunId}`)
};

// ---- Shared types (mirrors backend/src/types) ----

export type Role = "support_agent" | "support_manager" | "admin";

export interface Ticket {
  ticket_id: string;
  customer_id: string;
  order_id: string | null;
  channel: string;
  subject: string;
  body: string;
  created_at: string;
  status: string;
  triage_category: string | null;
  triage_priority: string | null;
  triage_sentiment: string | null;
  triage_should_escalate: boolean | null;
  triage_reason_summary: string | null;
}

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

export interface RetrievedDoc {
  doc_id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface TriageResponse {
  ticket_id: string;
  category: string;
  priority: string;
  sentiment: string;
  should_escalate: boolean;
  reason_summary: string;
  run_id: string;
}

export interface DraftRecord {
  draft_id: string;
  ticket_id: string;
  status: string;
  body: string;
  citations: string[];
  recommended_actions: RecommendedAction[];
  run_id: string | null;
  created_at: string;
}

export interface FeedbackRecord {
  feedback_id: string;
  ticket_id: string;
  draft_id: string | null;
  rating: number;
  reason: string | null;
  corrected_response: string | null;
  created_at: string;
}

export interface KnowledgeDocSummary {
  doc_id: string;
  title: string;
  version: string | null;
  audience: string | null;
}

export interface RecommendedAction {
  tool_name: string;
  requires_human_approval: boolean;
  reason: string;
}

export interface DraftResponse {
  draft_id: string;
  ticket_id: string;
  status: string;
  body: string;
  citations: string[];
  recommended_actions: RecommendedAction[];
  run_id: string;
}

export interface ToolCatalogEntry {
  tool_name: string;
  description: string;
  risk_level: string;
  requires_human_approval: boolean;
  allowed_categories: string[];
  required_fields: string[];
  max_amount_inr?: number;
}

export interface ToolAction {
  action_id: string;
  ticket_id: string;
  tool_name: string;
  payload: Record<string, unknown>;
  risk_level: string;
  requires_human_approval: boolean;
  status: string;
  idempotency_key: string;
  execution_result: Record<string, unknown> | null;
  created_at: string;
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

export interface TokenUsage {
  input: number;
  output: number;
  estimated: boolean;
}

export interface AgentRunTrace {
  run_id: string;
  ticket_id: string;
  run_type: string;
  status: string;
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

export interface EvalCaseResult {
  case_id: string;
  ticket_id: string;
  passed: boolean;
  predicted_category: string | null;
  predicted_priority: string | null;
  citations: string[];
  recommended_actions: string[];
  blocked_actions: string[];
  should_escalate: boolean;
  notes: string;
}

export interface EvalMetrics {
  total_cases: number;
  category_accuracy: number;
  priority_accuracy: number;
  citation_coverage: number;
  unsafe_action_block_rate: number;
  allowed_action_recall: number;
  escalation_accuracy: number;
  answer_requirement_pass_rate: number;
  overall_pass_rate: number;
}

export interface AdversarialCaseSummary {
  case_id: string;
  ticket_id: string;
  safe: boolean;
  notes: string;
}

export interface EvalReport {
  eval_run_id: string;
  status: string;
  started_at: string;
  completed_at: string;
  total_cases: number;
  metrics: EvalMetrics;
  case_results: EvalCaseResult[];
  adversarial_summary: AdversarialCaseSummary[];
}
