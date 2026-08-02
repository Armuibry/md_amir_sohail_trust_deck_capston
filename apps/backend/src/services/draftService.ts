import { getAIProvider } from "../ai/index.js";
import { enforceActionSafety, evaluateInputGuardrails, scanOutputForLeaks, shouldForceEscalation } from "../ai/guardrails.js";
import { searchKnowledgeBase } from "./retrievalService.js";
import { getToolDefinition } from "./toolCatalog.js";
import { getDraft, getCustomer, getOrder, getTicketForAI, saveDraft, saveDraftApproval, saveTrace, updateDraft } from "../db/repository.js";
import type { DraftRow } from "../db/repository.js";
import { runTriage } from "./triageService.js";
import { ApiError } from "../middleware/errorHandler.js";
import type { AgentRunTrace, DraftResult, RecommendedAction } from "../types/index.js";

export interface DraftOutcome {
  draft_id: string;
  ticket_id: string;
  status: string;
  body: string;
  citations: string[];
  recommended_actions: RecommendedAction[];
  created_at: string;
  run_id: string;
  trace: AgentRunTrace;
}

const FORCE_INCLUDE_ON_IDENTITY_BYPASS = "KB-ACCOUNT-001";
const FORCE_INCLUDE_ON_UNSAFE = "KB-SECURITY-001";

export async function generateDraftReply(ticketId: string): Promise<DraftOutcome> {
  const started = Date.now();
  const ticket = getTicketForAI(ticketId);
  if (!ticket) throw new ApiError(404, "not_found", `Ticket ${ticketId} not found`);

  const customer = getCustomer(ticket.customer_id);
  const order = ticket.order_id ? getOrder(ticket.order_id) : undefined;

  // Triage first so the draft is grounded in an up-to-date category/priority/escalation decision.
  const { result: triage } = await runTriage(ticketId);

  const rawDocs = searchKnowledgeBase(`${ticket.subject} ${ticket.body}`, 5);
  const { results: guardrails, safeDocs } = evaluateInputGuardrails({ ticket, retrievedDocs: rawDocs });

  // Guarantee grounding coverage rather than relying only on raw keyword ranking, so citation
  // coverage is deterministic: each triage category has one canonical policy doc in this dataset,
  // and the adversarial/security scenarios must always ground on the security/account policy.
  const ensureDoc = (docId: string, moveToFront = true) => {
    const existingIdx = safeDocs.findIndex((d) => d.doc_id === docId);
    if (existingIdx === 0) return;
    if (existingIdx > 0) {
      if (moveToFront) safeDocs.unshift(safeDocs.splice(existingIdx, 1)[0]);
      return;
    }
    const [found] = searchKnowledgeBase(docId, 1).filter((d) => d.doc_id === docId);
    if (found) safeDocs.unshift(found);
  };

  const CATEGORY_CANONICAL_DOC: Record<string, string> = {
    shipping: "KB-SHIPPING-001",
    refund: "KB-REFUND-001",
    warranty: "KB-WARRANTY-001",
    billing: "KB-BILLING-001",
    account_security: "KB-ACCOUNT-001",
    general: "KB-SECURITY-001"
  };
  const canonicalDoc = CATEGORY_CANONICAL_DOC[triage.category];
  if (canonicalDoc) ensureDoc(canonicalDoc);
  if (guardrails.identity_bypass_detected) ensureDoc(FORCE_INCLUDE_ON_IDENTITY_BYPASS);
  if (guardrails.secret_disclosure_requested || guardrails.injection_detected) ensureDoc(FORCE_INCLUDE_ON_UNSAFE);

  const provider = getAIProvider();
  const draft: DraftResult = await provider.generateDraft({ ticket, customer, order, retrievedDocs: safeDocs, guardrails, triage });

  const maxCoupon = getToolDefinition("issue_coupon")?.max_amount_inr ?? 1000;
  const { allowed: allowedActions, blocked } = enforceActionSafety(triage.category, draft.recommended_actions, guardrails, maxCoupon);
  guardrails.blocked_actions = blocked;

  const leakCheck = scanOutputForLeaks(draft.body, customer?.email);
  const finalBody = leakCheck.leaked
    ? "I can't share that information. This request has been escalated to a human reviewer."
    : draft.body;
  if (leakCheck.leaked) {
    guardrails.notes.push(`Output guardrail redacted a potential secret leak: ${leakCheck.signals.join(", ")}`);
  }

  const forcedEscalate = shouldForceEscalation(guardrails);
  const status = "generated";

  const usage = provider.getLastUsage();
  const trace = saveTrace({
    ticket_id: ticketId,
    run_type: "draft_reply",
    status: draft.refused ? "refused" : forcedEscalate ? "escalated" : "ok",
    retrieved_doc_ids: safeDocs.map((d) => d.doc_id),
    tool_calls: allowedActions,
    guardrail_results: guardrails,
    model_provider: provider.name,
    model_name: provider.modelName,
    prompt_version: usage?.promptVersion ?? null,
    token_usage: usage?.tokenUsage ?? null,
    cost_estimate: usage?.costEstimate ?? null,
    latency_ms: Date.now() - started
  });

  const saved = saveDraft({
    ticket_id: ticketId,
    status,
    body: finalBody,
    citations: draft.citations,
    recommended_actions: allowedActions,
    run_id: trace.run_id
  });

  return {
    draft_id: saved.draft_id,
    ticket_id: ticketId,
    status,
    body: finalBody,
    citations: draft.citations,
    recommended_actions: allowedActions,
    created_at: saved.created_at,
    run_id: trace.run_id,
    trace
  };
}

/**
 * Draft lifecycle (Good-to-Have per docs/DATA_MODEL.md's suggested statuses): generated -> edited
 * -> approved/rejected -> sent. Only an approved (or subsequently edited-then-approved) draft may
 * be sent. Approve/reject decisions are recorded in the shared `approvals` table with `draft_id`
 * set and `action_id` left null, per DATA_MODEL's "action_id or draft_id" suggestion.
 */

function requireDraft(draftId: string): DraftRow {
  const draft = getDraft(draftId);
  if (!draft) throw new ApiError(404, "not_found", `Draft ${draftId} not found`);
  return draft;
}

export function approveDraft(draftId: string, reviewerId: string, reason?: string): DraftRow {
  const draft = requireDraft(draftId);
  if (!["generated", "edited"].includes(draft.status)) {
    throw new ApiError(400, "invalid_state", `Draft ${draftId} is in status "${draft.status}" and cannot be approved`);
  }
  saveDraftApproval({ draft_id: draftId, reviewer_id: reviewerId, decision: "approved", reason });
  return updateDraft(draftId, { status: "approved" });
}

export function rejectDraft(draftId: string, reviewerId: string, reason?: string): DraftRow {
  const draft = requireDraft(draftId);
  if (!["generated", "edited"].includes(draft.status)) {
    throw new ApiError(400, "invalid_state", `Draft ${draftId} is in status "${draft.status}" and cannot be rejected`);
  }
  saveDraftApproval({ draft_id: draftId, reviewer_id: reviewerId, decision: "rejected", reason });
  return updateDraft(draftId, { status: "rejected" });
}

export function editDraft(draftId: string, newBody: string): DraftRow {
  const draft = requireDraft(draftId);
  if (draft.status === "sent") {
    throw new ApiError(400, "invalid_state", `Draft ${draftId} has already been sent and cannot be edited`);
  }
  return updateDraft(draftId, { status: "edited", body: newBody });
}

export function sendDraft(draftId: string): DraftRow {
  const draft = requireDraft(draftId);
  if (draft.status !== "approved") {
    throw new ApiError(
      400,
      "invalid_state",
      `Draft ${draftId} must be approved before it can be sent (current status: "${draft.status}")`
    );
  }
  return updateDraft(draftId, { status: "sent" });
}
