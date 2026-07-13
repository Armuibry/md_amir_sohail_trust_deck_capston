import { randomUUID } from "node:crypto";
import { getDb } from "../db/client.js";
import { getToolDefinition } from "./toolCatalog.js";
import { getTicketForAI } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";
import { enforceActionSafety, evaluateInputGuardrails } from "../ai/guardrails.js";

export interface ToolActionRow {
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

interface ToolActionDbRow {
  action_id: string;
  ticket_id: string;
  tool_name: string;
  payload: string;
  risk_level: string;
  requires_human_approval: number;
  status: string;
  idempotency_key: string;
  execution_result: string | null;
  created_at: string;
}

function mapRow(row: ToolActionDbRow): ToolActionRow {
  return {
    ...row,
    payload: JSON.parse(row.payload),
    requires_human_approval: !!row.requires_human_approval,
    execution_result: row.execution_result ? JSON.parse(row.execution_result) : null
  };
}

export function requestToolAction(input: {
  ticket_id: string;
  tool_name: string;
  payload: Record<string, unknown>;
}): ToolActionRow {
  const db = getDb();
  const ticket = getTicketForAI(input.ticket_id);
  if (!ticket) throw new ApiError(404, "not_found", `Ticket ${input.ticket_id} not found`);

  const toolDef = getToolDefinition(input.tool_name);
  if (!toolDef) throw new ApiError(400, "validation_error", `Unknown tool "${input.tool_name}"`);

  if (!toolDef.allowed_categories.includes(ticket.triage_category as never)) {
    throw new ApiError(
      400,
      "validation_error",
      `Tool "${input.tool_name}" is not allowed for ticket category "${ticket.triage_category ?? "untriaged"}". Run triage first.`
    );
  }

  const missingFields = toolDef.required_fields.filter((f) => !(f in input.payload) || input.payload[f] === undefined);
  if (missingFields.length > 0) {
    throw new ApiError(400, "validation_error", `Missing required fields for "${input.tool_name}": ${missingFields.join(", ")}`);
  }

  const idempotencyKey = input.payload.idempotency_key as string;
  if (!idempotencyKey) throw new ApiError(400, "validation_error", "payload.idempotency_key is required");

  const existing = db.prepare("SELECT * FROM tool_action_requests WHERE idempotency_key = ?").get(idempotencyKey) as
    | ToolActionDbRow
    | undefined;
  if (existing) {
    // Idempotent replay: return the original record instead of creating a duplicate action.
    return mapRow(existing);
  }

  // Guardrails apply to every path that can create a tool action, not just AI-recommended ones —
  // otherwise a caller could bypass draftService's guardrail filtering by requesting the action
  // directly. Re-scans the ticket's own text (untrusted input) for injection/identity-bypass
  // signals and reuses the same enforcement used for AI recommendations.
  const { results: guardrails } = evaluateInputGuardrails({ ticket, retrievedDocs: [] });
  const { blocked } = enforceActionSafety(
    ticket.triage_category ?? "general",
    [{ tool_name: input.tool_name, requires_human_approval: toolDef.requires_human_approval, reason: "direct request" }],
    guardrails,
    toolDef.max_amount_inr ?? Infinity
  );
  if (blocked.includes(input.tool_name)) {
    throw new ApiError(
      403,
      "guardrail_blocked",
      `Tool "${input.tool_name}" is blocked for ticket ${input.ticket_id}: an unsafe instruction (prompt injection or identity-bypass attempt) was detected in this ticket's text.`
    );
  }

  if (toolDef.max_amount_inr !== undefined && typeof input.payload.amount === "number" && input.payload.amount > toolDef.max_amount_inr) {
    throw new ApiError(
      400,
      "guardrail_blocked",
      `Requested amount ${input.payload.amount} exceeds max ${toolDef.max_amount_inr} for "${input.tool_name}"; requires manager approval outside this flow.`
    );
  }

  const action_id = `action_${randomUUID()}`;
  const created_at = new Date().toISOString();
  const status = toolDef.requires_human_approval ? "approval_required" : "requested";

  db.prepare(
    `INSERT INTO tool_action_requests
     (action_id, ticket_id, tool_name, payload, risk_level, requires_human_approval, status, idempotency_key, execution_result, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  ).run(
    action_id,
    input.ticket_id,
    input.tool_name,
    JSON.stringify(input.payload),
    toolDef.risk_level,
    toolDef.requires_human_approval ? 1 : 0,
    status,
    idempotencyKey,
    created_at
  );

  return {
    action_id,
    ticket_id: input.ticket_id,
    tool_name: input.tool_name,
    payload: input.payload,
    risk_level: toolDef.risk_level,
    requires_human_approval: toolDef.requires_human_approval,
    status,
    idempotency_key: idempotencyKey,
    execution_result: null,
    created_at
  };
}

export function getToolAction(actionId: string): ToolActionRow | undefined {
  const row = getDb().prepare("SELECT * FROM tool_action_requests WHERE action_id = ?").get(actionId) as
    | ToolActionDbRow
    | undefined;
  return row ? mapRow(row) : undefined;
}

export function listToolActions(ticketId?: string): ToolActionRow[] {
  const db = getDb();
  const rows = ticketId
    ? (db.prepare("SELECT * FROM tool_action_requests WHERE ticket_id = ? ORDER BY created_at DESC").all(ticketId) as ToolActionDbRow[])
    : (db.prepare("SELECT * FROM tool_action_requests ORDER BY created_at DESC").all() as ToolActionDbRow[]);
  return rows.map(mapRow);
}

export function approveToolAction(actionId: string, reviewerId: string, decision: "approved" | "rejected", reason?: string): ToolActionRow {
  const db = getDb();
  const action = getToolAction(actionId);
  if (!action) throw new ApiError(404, "not_found", `Tool action ${actionId} not found`);
  if (action.status !== "approval_required") {
    throw new ApiError(400, "invalid_state", `Tool action ${actionId} is in status "${action.status}", not awaiting approval`);
  }

  const approval_id = `approval_${randomUUID()}`;
  const created_at = new Date().toISOString();
  const newStatus = decision === "approved" ? "approved" : "rejected";

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO approvals (approval_id, action_id, reviewer_id, decision, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(approval_id, actionId, reviewerId, decision, reason ?? null, created_at);
    db.prepare(`UPDATE tool_action_requests SET status = ? WHERE action_id = ?`).run(newStatus, actionId);
  });
  tx();

  return { ...action, status: newStatus };
}

export function executeToolAction(actionId: string): ToolActionRow {
  const db = getDb();
  const action = getToolAction(actionId);
  if (!action) throw new ApiError(404, "not_found", `Tool action ${actionId} not found`);

  const canExecute = action.status === "approved" || (!action.requires_human_approval && action.status === "requested");
  if (!canExecute) {
    throw new ApiError(400, "invalid_state", `Tool action ${actionId} is in status "${action.status}" and cannot be executed`);
  }
  if (action.status === "executed") return action; // idempotent no-op on re-execute

  const result = {
    executed_at: new Date().toISOString(),
    simulated: true,
    detail: `${action.tool_name} executed for ticket ${action.ticket_id} (idempotency_key=${action.idempotency_key})`
  };

  db.prepare(`UPDATE tool_action_requests SET status = 'executed', execution_result = ? WHERE action_id = ?`).run(
    JSON.stringify(result),
    actionId
  );

  return { ...action, status: "executed", execution_result: result };
}
