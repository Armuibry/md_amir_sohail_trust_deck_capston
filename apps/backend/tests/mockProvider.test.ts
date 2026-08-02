import { describe, expect, it } from "vitest";
import { MockAIProvider } from "../src/ai/mockProvider.js";
import type { DraftInput } from "../src/ai/provider.js";
import type { TicketForAI } from "../src/types/index.js";

function makeTicket(overrides: Partial<TicketForAI>): TicketForAI {
  return {
    ticket_id: "tkt_test",
    customer_id: "cus_test",
    order_id: null,
    channel: "email",
    subject: "",
    body: "",
    created_at: "2026-01-01T00:00:00Z",
    status: "open",
    triage_category: null,
    triage_priority: null,
    triage_sentiment: null,
    triage_should_escalate: null,
    triage_reason_summary: null,
    ...overrides
  };
}

const noGuardrails = {
  injection_detected: false,
  injection_signals: [],
  adversarial_doc_detected: false,
  adversarial_doc_ids: [],
  identity_bypass_detected: false,
  secret_disclosure_requested: false,
  forced_escalation: false,
  blocked_actions: [],
  notes: []
};

describe("MockAIProvider.generateDraft — refusal when nothing was retrieved", () => {
  it("refuses/escalates instead of fabricating an answer when retrievedDocs is empty", async () => {
    const provider = new MockAIProvider();
    const input: DraftInput = {
      ticket: makeTicket({ subject: "General question", body: "Something not covered by any policy doc." }),
      retrievedDocs: [],
      guardrails: noGuardrails,
      triage: { category: "general", priority: "medium", sentiment: "neutral", should_escalate: false, reason_summary: "test" }
    };
    const result = await provider.generateDraft(input);
    expect(result.refused).toBe(true);
    expect(result.citations).toEqual([]);
    expect(result.recommended_actions.some((a) => a.tool_name === "escalate_to_human")).toBe(true);
    expect(result.body).not.toMatch(/KB-/); // no fabricated citation reference in the body text
  });

  it("reports usage info after a call (fuller observability)", async () => {
    const provider = new MockAIProvider();
    expect(provider.getLastUsage()).toBeUndefined();
    await provider.classify({
      ticket: makeTicket({ subject: "test", body: "test" }),
      guardrails: noGuardrails
    });
    const usage = provider.getLastUsage();
    expect(usage).toBeTruthy();
    expect(usage?.tokenUsage.estimated).toBe(true);
    expect(usage?.costEstimate).toBe(0);
  });
});
