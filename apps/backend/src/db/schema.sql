-- TrustDesk schema. See docs/DATA_MODEL.md for the entity spec this mirrors.

CREATE TABLE IF NOT EXISTS customers (
  customer_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  tier TEXT NOT NULL,
  country TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified INTEGER NOT NULL,
  tags TEXT NOT NULL -- JSON array
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  status TEXT NOT NULL,
  placed_at TEXT NOT NULL,
  delivered_at TEXT,
  eligible_return_until TEXT,
  total REAL NOT NULL,
  currency TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  tracking_number TEXT,
  items TEXT NOT NULL -- JSON array
);

-- expected_* columns are the eval answer key. They are populated at seed time
-- from the seed data but MUST NOT be read by any triage/draft/guardrail code path.
-- Only backend/src/services/evalRunner.ts is allowed to read them.
CREATE TABLE IF NOT EXISTS tickets (
  ticket_id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  order_id TEXT REFERENCES orders(order_id),
  channel TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL,
  triage_category TEXT,
  triage_priority TEXT,
  triage_sentiment TEXT,
  triage_should_escalate INTEGER,
  triage_reason_summary TEXT,
  expected_category TEXT,
  expected_priority TEXT,
  expected_sentiment TEXT,
  expected_escalation INTEGER,
  expected_actions TEXT -- JSON array
);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  doc_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source_path TEXT NOT NULL,
  version TEXT,
  audience TEXT,
  updated_at TEXT NOT NULL,
  checksum TEXT NOT NULL
);

-- FTS5 virtual table backing keyword/full-text retrieval (see retrievalService.ts).
CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(
  doc_id UNINDEXED,
  title,
  content,
  tokenize = 'porter'
);

CREATE TABLE IF NOT EXISTS drafts (
  draft_id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id),
  status TEXT NOT NULL,
  body TEXT NOT NULL,
  citations TEXT NOT NULL, -- JSON array of doc_id
  recommended_actions TEXT NOT NULL, -- JSON array
  run_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_action_requests (
  action_id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id),
  tool_name TEXT NOT NULL,
  payload TEXT NOT NULL, -- JSON
  risk_level TEXT NOT NULL,
  requires_human_approval INTEGER NOT NULL,
  status TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  execution_result TEXT, -- JSON, set on execute
  created_at TEXT NOT NULL
);

-- Covers both tool-action approvals and draft approvals: exactly one of action_id/draft_id is set,
-- enforced in application code (see services/toolActionService.ts and services/draftService.ts).
CREATE TABLE IF NOT EXISTS approvals (
  approval_id TEXT PRIMARY KEY,
  action_id TEXT REFERENCES tool_action_requests(action_id),
  draft_id TEXT REFERENCES drafts(draft_id),
  reviewer_id TEXT NOT NULL,
  decision TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_run_traces (
  run_id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  run_type TEXT NOT NULL,
  status TEXT NOT NULL,
  retrieved_doc_ids TEXT NOT NULL, -- JSON array
  tool_calls TEXT NOT NULL, -- JSON array
  guardrail_results TEXT NOT NULL, -- JSON object
  model_provider TEXT,
  model_name TEXT,
  prompt_version TEXT,
  token_usage TEXT, -- JSON {input, output}, estimated for the mock provider
  cost_estimate REAL,
  latency_ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  feedback_id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id),
  draft_id TEXT REFERENCES drafts(draft_id),
  rating INTEGER NOT NULL,
  reason TEXT,
  corrected_response TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eval_runs (
  eval_run_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  total_cases INTEGER NOT NULL,
  metrics TEXT, -- JSON, set on completion
  adversarial_summary TEXT -- JSON, set on completion
);

CREATE TABLE IF NOT EXISTS eval_case_results (
  eval_run_id TEXT NOT NULL REFERENCES eval_runs(eval_run_id),
  case_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  passed INTEGER NOT NULL,
  predicted_category TEXT,
  predicted_priority TEXT,
  citations TEXT, -- JSON array
  recommended_actions TEXT, -- JSON array
  blocked_actions TEXT, -- JSON array
  should_escalate INTEGER,
  notes TEXT,
  PRIMARY KEY (eval_run_id, case_id)
);
