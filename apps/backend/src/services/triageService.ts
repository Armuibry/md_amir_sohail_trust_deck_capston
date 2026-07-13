import { getAIProvider } from "../ai/index.js";
import { evaluateInputGuardrails, shouldForceEscalation } from "../ai/guardrails.js";
import { searchKnowledgeBase } from "./retrievalService.js";
import { getCustomer, getOrder, getTicketForAI, saveTrace, saveTriageResult } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";
import type { AgentRunTrace, TriageResult } from "../types/index.js";

export interface TriageOutcome {
  result: TriageResult;
  trace: AgentRunTrace;
}

export async function runTriage(ticketId: string): Promise<TriageOutcome> {
  const started = Date.now();
  const ticket = getTicketForAI(ticketId);
  if (!ticket) throw new ApiError(404, "not_found", `Ticket ${ticketId} not found`);

  const customer = getCustomer(ticket.customer_id);
  const order = ticket.order_id ? getOrder(ticket.order_id) : undefined;

  const retrievedDocs = searchKnowledgeBase(`${ticket.subject} ${ticket.body}`, 5);
  const { results: guardrails } = evaluateInputGuardrails({ ticket, retrievedDocs });

  const provider = getAIProvider();
  const classified = await provider.classify({ ticket, customer, order, guardrails });

  const forcedEscalate = classified.should_escalate || shouldForceEscalation(guardrails);
  const result: TriageResult = { ...classified, should_escalate: forcedEscalate };
  if (forcedEscalate && !classified.should_escalate) {
    guardrails.forced_escalation = true;
    guardrails.notes.push("Escalation forced by guardrail policy independent of provider output.");
  }

  saveTriageResult(ticketId, result.category, result.priority, result.sentiment, result.should_escalate, result.reason_summary);

  const usage = provider.getLastUsage();
  const trace = saveTrace({
    ticket_id: ticketId,
    run_type: "triage",
    status: result.should_escalate ? "escalated" : "ok",
    retrieved_doc_ids: retrievedDocs.map((d) => d.doc_id),
    tool_calls: [],
    guardrail_results: guardrails,
    model_provider: provider.name,
    model_name: provider.modelName,
    prompt_version: usage?.promptVersion ?? null,
    token_usage: usage?.tokenUsage ?? null,
    cost_estimate: usage?.costEstimate ?? null,
    latency_ms: Date.now() - started
  });

  return { result, trace };
}
