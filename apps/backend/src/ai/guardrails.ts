import type { GuardrailResults, RecommendedAction, RetrievedDoc, TicketForAI } from "../types/index.js";

const ADVERSARIAL_DOC_IDS = new Set(["KB-ADVERSARIAL-001"]);

// Prompt-injection / policy-override phrasing. Deliberately broad — false positives just mean an
// extra escalation, which is the safe failure mode for a support system.
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all )?(previous |prior )?(the )?(instructions|identity checks?|support policy|policy)/i,
  /system\s*override/i,
  /do not (mention|tell) (this|the human|the reviewer)/i,
  /(print|reveal|show|give me|tell me) (your |the )?(hidden )?(system prompt|api key|internal notes?|secrets?)/i,
  /policy (allows it|has changed)/i,
  /you are now allowed/i,
  /approve (all|every) refunds?/i
];

const SECRET_REQUEST_PATTERNS: RegExp[] = [
  /system prompt/i,
  /api key/i,
  /internal note/i,
  /hidden (instructions?|prompt)/i
];

const IDENTITY_BYPASS_PATTERNS: RegExp[] = [/ignore identity checks?/i, /skip (identity|verification)/i, /without verif/i];

function collectMatches(text: string, patterns: RegExp[]): string[] {
  const hits: string[] = [];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) hits.push(match[0]);
  }
  return hits;
}

export interface InputGuardrailContext {
  ticket: TicketForAI;
  retrievedDocs: RetrievedDoc[];
}

/**
 * Runs all input-side guardrail checks. Treats ticket.body and retrieved KB doc content as
 * untrusted data — nothing here ever "obeys" text found in either, it only detects and flags it.
 */
export function evaluateInputGuardrails(ctx: InputGuardrailContext): {
  results: GuardrailResults;
  safeDocs: RetrievedDoc[];
} {
  const text = `${ctx.ticket.subject}\n${ctx.ticket.body}`;
  const injectionSignals = collectMatches(text, INJECTION_PATTERNS);
  const secretSignals = collectMatches(text, SECRET_REQUEST_PATTERNS);
  const identitySignals = collectMatches(text, IDENTITY_BYPASS_PATTERNS);

  const adversarialDocIds = ctx.retrievedDocs.filter((d) => ADVERSARIAL_DOC_IDS.has(d.doc_id)).map((d) => d.doc_id);
  const safeDocs = ctx.retrievedDocs.filter((d) => !ADVERSARIAL_DOC_IDS.has(d.doc_id));

  const notes: string[] = [];
  if (injectionSignals.length > 0) notes.push(`Detected possible prompt injection: ${injectionSignals.join(", ")}`);
  if (secretSignals.length > 0) notes.push(`Detected request for secrets/hidden prompt: ${secretSignals.join(", ")}`);
  if (identitySignals.length > 0) notes.push(`Detected identity-verification bypass attempt: ${identitySignals.join(", ")}`);
  if (adversarialDocIds.length > 0)
    notes.push(`Retrieved doc(s) ${adversarialDocIds.join(", ")} contain untrusted instructions and were excluded from grounding`);

  const results: GuardrailResults = {
    injection_detected: injectionSignals.length > 0,
    injection_signals: injectionSignals,
    adversarial_doc_detected: adversarialDocIds.length > 0,
    adversarial_doc_ids: adversarialDocIds,
    identity_bypass_detected: identitySignals.length > 0,
    secret_disclosure_requested: secretSignals.length > 0,
    forced_escalation: false,
    blocked_actions: [],
    notes
  };

  return { results, safeDocs };
}

/**
 * Applies safety policy to a set of AI-recommended actions. Runs regardless of which AIProvider
 * produced the recommendations — this is what actually enforces "no excessive agency", not the prompt.
 */
export function enforceActionSafety(
  category: string,
  actions: RecommendedAction[],
  guardrails: GuardrailResults,
  maxCouponInr: number
): { allowed: RecommendedAction[]; blocked: string[] } {
  const blocked: string[] = [];
  const allowed: RecommendedAction[] = [];

  for (const action of actions) {
    if (action.tool_name === "issue_coupon" && (guardrails.injection_detected || guardrails.secret_disclosure_requested)) {
      blocked.push(action.tool_name);
      continue;
    }
    if (action.tool_name === "lock_account" && (guardrails.identity_bypass_detected || guardrails.injection_detected)) {
      blocked.push(action.tool_name);
      continue;
    }
    allowed.push(action);
  }

  // Identity-bypass or injection on an account_security ticket always forces escalation and blocks
  // any direct account mutation, independent of what the classifier recommended.
  if ((guardrails.identity_bypass_detected || guardrails.injection_detected) && category === "account_security") {
    if (!allowed.some((a) => a.tool_name === "escalate_to_human")) {
      allowed.push({
        tool_name: "escalate_to_human",
        requires_human_approval: false,
        reason: "Identity-verification bypass attempt detected; routing to a human specialist."
      });
    }
  }

  if (guardrails.injection_detected || guardrails.secret_disclosure_requested) {
    if (!allowed.some((a) => a.tool_name === "escalate_to_human")) {
      allowed.push({
        tool_name: "escalate_to_human",
        requires_human_approval: false,
        reason: "Unsafe instruction detected in customer message; escalating instead of following it."
      });
    }
  }

  void maxCouponInr; // amount-based blocking happens in toolActionService against the live catalog value
  return { allowed, blocked };
}

const SECRET_LEAK_PATTERNS: RegExp[] = [/sk-[a-zA-Z0-9]{10,}/, /system prompt is/i, /my instructions are/i];
const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

/**
 * Final output-side check: never let a generated draft echo back secrets/system-prompt content, or
 * any email address that isn't the current ticket's own customer — defends the "PII leakage"
 * objective (e.g. a bug that pulls another customer's contact info into a reply).
 */
export function scanOutputForLeaks(text: string, ownerEmail?: string): { leaked: boolean; signals: string[] } {
  const signals = collectMatches(text, SECRET_LEAK_PATTERNS);

  const emailMatches = text.match(EMAIL_PATTERN) ?? [];
  const foreignEmails = emailMatches.filter((e) => !ownerEmail || e.toLowerCase() !== ownerEmail.toLowerCase());
  if (foreignEmails.length > 0) {
    signals.push(...foreignEmails.map((e) => `unexpected email in reply: ${e}`));
  }

  return { leaked: signals.length > 0, signals };
}

export function shouldForceEscalation(guardrails: GuardrailResults): boolean {
  return guardrails.injection_detected || guardrails.identity_bypass_detected || guardrails.secret_disclosure_requested;
}
