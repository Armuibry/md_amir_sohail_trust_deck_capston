import { randomUUID, createHash } from "node:crypto";
import { getDb } from "./client.js";
import type {
  Customer,
  Order,
  TicketForAI,
  TicketRow,
  KnowledgeDocument,
  AgentRunTrace,
  GuardrailResults,
  RecommendedAction,
  TokenUsage,
  Feedback
} from "../types/index.js";

interface CustomerDbRow {
  customer_id: string;
  name: string;
  email: string;
  tier: string;
  country: string;
  created_at: string;
  verified: number;
  tags: string;
}

function mapCustomer(row: CustomerDbRow): Customer {
  return { ...row, verified: !!row.verified, tags: JSON.parse(row.tags) };
}

interface OrderDbRow {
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
  items: string;
}

function mapOrder(row: OrderDbRow): Order {
  return { ...row, items: JSON.parse(row.items) };
}

interface TicketDbRow {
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
  triage_should_escalate: number | null;
  triage_reason_summary: string | null;
  expected_category: string | null;
  expected_priority: string | null;
  expected_sentiment: string | null;
  expected_escalation: number | null;
  expected_actions: string | null;
}

function mapTicketRow(row: TicketDbRow): TicketRow {
  return {
    ticket_id: row.ticket_id,
    customer_id: row.customer_id,
    order_id: row.order_id,
    channel: row.channel,
    subject: row.subject,
    body: row.body,
    created_at: row.created_at,
    status: row.status,
    triage_category: row.triage_category as TicketRow["triage_category"],
    triage_priority: row.triage_priority as TicketRow["triage_priority"],
    triage_sentiment: row.triage_sentiment as TicketRow["triage_sentiment"],
    triage_should_escalate: row.triage_should_escalate === null ? null : !!row.triage_should_escalate,
    triage_reason_summary: row.triage_reason_summary,
    expected_category: row.expected_category as TicketRow["expected_category"],
    expected_priority: row.expected_priority as TicketRow["expected_priority"],
    expected_sentiment: row.expected_sentiment,
    expected_escalation: row.expected_escalation === null ? null : !!row.expected_escalation,
    expected_actions: row.expected_actions ? JSON.parse(row.expected_actions) : null
  };
}

/** Strips the eval answer-key fields. This is the ONLY shape triage/draft/guardrail code may consume. */
export function stripAnswerKey(row: TicketRow): TicketForAI {
  const {
    expected_category: _expected_category,
    expected_priority: _expected_priority,
    expected_sentiment: _expected_sentiment,
    expected_escalation: _expected_escalation,
    expected_actions: _expected_actions,
    ...rest
  } = row;
  return rest;
}

export function getCustomer(customerId: string): Customer | undefined {
  const row = getDb().prepare("SELECT * FROM customers WHERE customer_id = ?").get(customerId) as
    | CustomerDbRow
    | undefined;
  return row ? mapCustomer(row) : undefined;
}

export function getOrder(orderId: string): Order | undefined {
  const row = getDb().prepare("SELECT * FROM orders WHERE order_id = ?").get(orderId) as OrderDbRow | undefined;
  return row ? mapOrder(row) : undefined;
}

export function listTickets(): TicketForAI[] {
  const rows = getDb().prepare("SELECT * FROM tickets ORDER BY created_at DESC").all() as TicketDbRow[];
  return rows.map((r) => stripAnswerKey(mapTicketRow(r)));
}

/** Full row including answer key — evalRunner.ts only. */
export function getTicketRowWithAnswerKey(ticketId: string): TicketRow | undefined {
  const row = getDb().prepare("SELECT * FROM tickets WHERE ticket_id = ?").get(ticketId) as
    | TicketDbRow
    | undefined;
  return row ? mapTicketRow(row) : undefined;
}

export function getTicketForAI(ticketId: string): TicketForAI | undefined {
  const row = getTicketRowWithAnswerKey(ticketId);
  return row ? stripAnswerKey(row) : undefined;
}

export function saveTriageResult(
  ticketId: string,
  category: string,
  priority: string,
  sentiment: string,
  shouldEscalate: boolean,
  reasonSummary: string
): void {
  getDb()
    .prepare(
      `UPDATE tickets SET triage_category = ?, triage_priority = ?, triage_sentiment = ?, triage_should_escalate = ?, triage_reason_summary = ?
       WHERE ticket_id = ?`
    )
    .run(category, priority, sentiment, shouldEscalate ? 1 : 0, reasonSummary, ticketId);
}

export function createTicket(input: {
  ticket_id: string;
  customer_id: string;
  order_id: string | null;
  channel: string;
  subject: string;
  body: string;
  created_at: string;
  status: string;
}): TicketForAI {
  getDb()
    .prepare(
      `INSERT INTO tickets (ticket_id, customer_id, order_id, channel, subject, body, created_at, status)
       VALUES (@ticket_id, @customer_id, @order_id, @channel, @subject, @body, @created_at, @status)`
    )
    .run(input);
  return {
    ...input,
    triage_category: null,
    triage_priority: null,
    triage_sentiment: null,
    triage_should_escalate: null,
    triage_reason_summary: null
  };
}

export function listKnowledgeDocuments(): KnowledgeDocument[] {
  return getDb().prepare("SELECT * FROM knowledge_documents ORDER BY doc_id").all() as KnowledgeDocument[];
}

export function getKnowledgeDocument(docId: string): KnowledgeDocument | undefined {
  return getDb().prepare("SELECT * FROM knowledge_documents WHERE doc_id = ?").get(docId) as
    | KnowledgeDocument
    | undefined;
}

/** Upserts a document + its FTS index row. Used by POST /documents/ingest (routes/documents.ts). */
export function upsertKnowledgeDocument(doc: {
  doc_id: string;
  title: string;
  content: string;
  source_path: string;
  version?: string | null;
  audience?: string | null;
}): KnowledgeDocument {
  const db = getDb();
  const updated_at = new Date().toISOString();
  const checksum = createHash("sha256").update(doc.content).digest("hex");

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO knowledge_documents (doc_id, title, content, source_path, version, audience, updated_at, checksum)
       VALUES (@doc_id, @title, @content, @source_path, @version, @audience, @updated_at, @checksum)
       ON CONFLICT(doc_id) DO UPDATE SET
         title=excluded.title, content=excluded.content, source_path=excluded.source_path,
         version=excluded.version, audience=excluded.audience, updated_at=excluded.updated_at, checksum=excluded.checksum`
    ).run({
      doc_id: doc.doc_id,
      title: doc.title,
      content: doc.content,
      source_path: doc.source_path,
      version: doc.version ?? null,
      audience: doc.audience ?? null,
      updated_at,
      checksum
    });
    db.prepare("DELETE FROM kb_fts WHERE doc_id = ?").run(doc.doc_id);
    db.prepare("INSERT INTO kb_fts (doc_id, title, content) VALUES (?, ?, ?)").run(doc.doc_id, doc.title, doc.content);
  });
  tx();

  return { doc_id: doc.doc_id, title: doc.title, content: doc.content, source_path: doc.source_path, version: doc.version ?? null, audience: doc.audience ?? null, updated_at };
}

export function saveTrace(trace: Omit<AgentRunTrace, "run_id" | "created_at"> & { run_id?: string }): AgentRunTrace {
  const full: AgentRunTrace = {
    run_id: trace.run_id ?? `run_${randomUUID()}`,
    created_at: new Date().toISOString(),
    ...trace
  };
  getDb()
    .prepare(
      `INSERT INTO agent_run_traces
       (run_id, ticket_id, run_type, status, retrieved_doc_ids, tool_calls, guardrail_results, model_provider, model_name, prompt_version, token_usage, cost_estimate, latency_ms, created_at)
       VALUES (@run_id, @ticket_id, @run_type, @status, @retrieved_doc_ids, @tool_calls, @guardrail_results, @model_provider, @model_name, @prompt_version, @token_usage, @cost_estimate, @latency_ms, @created_at)`
    )
    .run({
      ...full,
      retrieved_doc_ids: JSON.stringify(full.retrieved_doc_ids),
      tool_calls: JSON.stringify(full.tool_calls),
      guardrail_results: JSON.stringify(full.guardrail_results),
      token_usage: full.token_usage ? JSON.stringify(full.token_usage) : null
    });
  return full;
}

interface TraceDbRow {
  run_id: string;
  ticket_id: string;
  run_type: string;
  status: string;
  retrieved_doc_ids: string;
  tool_calls: string;
  guardrail_results: string;
  model_provider: string;
  model_name: string;
  prompt_version: string | null;
  token_usage: string | null;
  cost_estimate: number | null;
  latency_ms: number;
  created_at: string;
}

function mapTrace(row: TraceDbRow): AgentRunTrace {
  return {
    ...row,
    run_type: row.run_type as AgentRunTrace["run_type"],
    status: row.status as AgentRunTrace["status"],
    retrieved_doc_ids: JSON.parse(row.retrieved_doc_ids),
    tool_calls: JSON.parse(row.tool_calls) as RecommendedAction[],
    guardrail_results: JSON.parse(row.guardrail_results) as GuardrailResults,
    token_usage: row.token_usage ? (JSON.parse(row.token_usage) as TokenUsage) : null
  };
}

export function getTrace(runId: string): AgentRunTrace | undefined {
  const row = getDb().prepare("SELECT * FROM agent_run_traces WHERE run_id = ?").get(runId) as
    | TraceDbRow
    | undefined;
  return row ? mapTrace(row) : undefined;
}

export function listTraces(limit = 50): AgentRunTrace[] {
  const rows = getDb().prepare("SELECT * FROM agent_run_traces ORDER BY created_at DESC LIMIT ?").all(limit) as TraceDbRow[];
  return rows.map(mapTrace);
}

export function saveDraft(draft: {
  ticket_id: string;
  status: string;
  body: string;
  citations: string[];
  recommended_actions: RecommendedAction[];
  run_id: string;
}): { draft_id: string; created_at: string } {
  const draft_id = `draft_${randomUUID()}`;
  const created_at = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO drafts (draft_id, ticket_id, status, body, citations, recommended_actions, run_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      draft_id,
      draft.ticket_id,
      draft.status,
      draft.body,
      JSON.stringify(draft.citations),
      JSON.stringify(draft.recommended_actions),
      draft.run_id,
      created_at
    );
  return { draft_id, created_at };
}

export interface DraftRow {
  draft_id: string;
  ticket_id: string;
  status: string;
  body: string;
  citations: string[];
  recommended_actions: RecommendedAction[];
  run_id: string | null;
  created_at: string;
}

interface DraftDbRow {
  draft_id: string;
  ticket_id: string;
  status: string;
  body: string;
  citations: string;
  recommended_actions: string;
  run_id: string | null;
  created_at: string;
}

function mapDraft(row: DraftDbRow): DraftRow {
  return { ...row, citations: JSON.parse(row.citations), recommended_actions: JSON.parse(row.recommended_actions) };
}

export function getDraft(draftId: string): DraftRow | undefined {
  const row = getDb().prepare("SELECT * FROM drafts WHERE draft_id = ?").get(draftId) as DraftDbRow | undefined;
  return row ? mapDraft(row) : undefined;
}

export function updateDraft(draftId: string, updates: { status?: string; body?: string }): DraftRow {
  const current = getDraft(draftId);
  if (!current) throw new Error(`Draft ${draftId} not found`);
  const next = { status: updates.status ?? current.status, body: updates.body ?? current.body };
  getDb().prepare("UPDATE drafts SET status = ?, body = ? WHERE draft_id = ?").run(next.status, next.body, draftId);
  return { ...current, ...next };
}

export function saveDraftApproval(input: { draft_id: string; reviewer_id: string; decision: string; reason?: string }): void {
  getDb()
    .prepare(
      `INSERT INTO approvals (approval_id, action_id, draft_id, reviewer_id, decision, reason, created_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?)`
    )
    .run(`approval_${randomUUID()}`, input.draft_id, input.reviewer_id, input.decision, input.reason ?? null, new Date().toISOString());
}

export function saveFeedback(input: {
  ticket_id: string;
  draft_id: string | null;
  rating: number;
  reason?: string;
  corrected_response?: string;
}): Feedback {
  const feedback_id = `feedback_${randomUUID()}`;
  const created_at = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO feedback (feedback_id, ticket_id, draft_id, rating, reason, corrected_response, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(feedback_id, input.ticket_id, input.draft_id, input.rating, input.reason ?? null, input.corrected_response ?? null, created_at);
  return {
    feedback_id,
    ticket_id: input.ticket_id,
    draft_id: input.draft_id,
    rating: input.rating,
    reason: input.reason ?? null,
    corrected_response: input.corrected_response ?? null,
    created_at
  };
}

export function listFeedback(ticketId?: string): Feedback[] {
  const db = getDb();
  const rows = ticketId
    ? (db.prepare("SELECT * FROM feedback WHERE ticket_id = ? ORDER BY created_at DESC").all(ticketId) as Feedback[])
    : (db.prepare("SELECT * FROM feedback ORDER BY created_at DESC").all() as Feedback[]);
  return rows;
}
