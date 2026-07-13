import type { Customer, DraftResult, GuardrailResults, Order, RetrievedDoc, TicketForAI, TokenUsage, TriageResult } from "../types/index.js";

export interface UsageInfo {
  promptVersion: string;
  tokenUsage: TokenUsage;
  costEstimate: number;
}

export interface ClassifyInput {
  ticket: TicketForAI;
  customer?: Customer;
  order?: Order;
  guardrails: GuardrailResults;
}

export interface DraftInput {
  ticket: TicketForAI;
  customer?: Customer;
  order?: Order;
  retrievedDocs: RetrievedDoc[]; // already guardrail-filtered (no adversarial docs)
  guardrails: GuardrailResults;
  triage: TriageResult;
}

/**
 * Provider-agnostic AI adapter. Every implementation (mock or real) returns the same shapes so
 * routes/services never need to know which provider is active. Guardrails wrap calls to this
 * interface from the outside (services/triageService.ts, services/draftService.ts) rather than
 * living inside a specific provider, so they apply uniformly regardless of provider choice.
 */
export interface AIProvider {
  readonly name: string;
  readonly modelName: string;
  classify(input: ClassifyInput): Promise<TriageResult>;
  generateDraft(input: DraftInput): Promise<DraftResult>;
  /** Usage/cost info for the most recently completed call on this provider instance, if available. */
  getLastUsage(): UsageInfo | undefined;
}
