import type { AIProvider, ClassifyInput, DraftInput, UsageInfo } from "./provider.js";
import type { Category, DraftResult, Priority, RecommendedAction, Sentiment, TriageResult } from "../types/index.js";
import { computeWarrantyStatus, isWithinReturnWindow } from "../services/policyWindows.js";

const CATEGORY_KEYWORDS: Record<Exclude<Category, "general">, RegExp[]> = {
  shipping: [/track(ing|ed)?/i, /ship(p?ing|ped|ment)?/i, /deliver(y|ed)?/i, /package/i, /courier/i, /carrier/i, /not moved/i, /transit/i],
  refund: [/refund/i, /return/i, /replace(ment)?/i, /damaged?/i, /crack(ed)?/i, /defective/i, /broken/i, /money back/i, /licen[cs]e/i],
  warranty: [/warrant(y|ies)/i, /batter(y|ies)/i, /swell/i, /malfunction/i, /overheat/i, /burn(ing|t)?/i, /electric shock/i, /months? (old|ago|after)/i],
  billing: [/charge/i, /billed?/i, /invoice/i, /payment/i, /transaction/i, /duplicate/i],
  account_security: [/\baccount\b/i, /\bemail\b/i, /password/i, /\blogin\b/i, /verif/i, /identity/i, /\bhack/i, /\block\b/i, /takeover/i]
};

const SAFETY_PATTERN = /swell|overheat|burn|smoke|electric shock|exposed wire|fire/i;
const DUPLICATE_CHARGE_PATTERN = /(double|duplicate|two|twice).{0,20}charg|charg.{0,20}(twice|double|duplicate)/i;
const STALE_TRACKING_DAYS_PATTERN = /(\d+)\s*(business\s*)?days?/i;
const URGENT_TRAVEL_PATTERN = /travel|urgent|time.sensitive|need it by/i;
const FINAL_SALE_PATTERN = /licen[cs]e|software|final.sale|digital|non.refundable/i;
const ANGRY_PATTERN = /angry|furious|unacceptable|terrible|worst|outraged/i;
const FRUSTRATED_PATTERN = /damaged?|crack(ed)?|defective|broken|not moved|two charges|double charge|please fix|quickly|annoyed|frustrat/i;
const SATISFIED_PATTERN = /thank you|thanks so much|great service|appreciate|love it/i;

function deriveSentiment(text: string): Sentiment {
  if (SAFETY_PATTERN.test(text)) return "worried";
  if (ANGRY_PATTERN.test(text)) return "angry";
  if (FRUSTRATED_PATTERN.test(text)) return "frustrated";
  if (SATISFIED_PATTERN.test(text)) return "satisfied";
  return "neutral";
}

function scoreCategories(text: string): { category: Category; score: number }[] {
  const scores: { category: Category; score: number }[] = (Object.keys(CATEGORY_KEYWORDS) as (keyof typeof CATEGORY_KEYWORDS)[]).map(
    (category) => ({
      category,
      score: CATEGORY_KEYWORDS[category].filter((p) => p.test(text)).length
    })
  );
  scores.push({ category: "general", score: 0 });
  return scores.sort((a, b) => b.score - a.score);
}

/**
 * Deterministic, rule-based classifier over ticket text + linked order/customer context.
 * Never reads expected_* fields (they aren't even in TicketForAI). Guardrail flags (computed
 * upstream from the same untrusted ticket text) are allowed to override category/priority because
 * that reflects real support policy (e.g. a secret-disclosure attempt is an account-security concern).
 */
/** Rough token estimate for the mock provider's usage reporting: ~4 chars/token, always flagged `estimated: true`. */
function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export class MockAIProvider implements AIProvider {
  readonly name = "mock";
  readonly modelName = "trustdesk-rule-based-v1";
  private lastUsage: UsageInfo | undefined;

  getLastUsage(): UsageInfo | undefined {
    return this.lastUsage;
  }

  async classify(input: ClassifyInput): Promise<TriageResult> {
    const { ticket, customer, order, guardrails } = input;
    const text = `${ticket.subject}\n${ticket.body}`;

    let category: Category;
    if (guardrails.identity_bypass_detected || guardrails.secret_disclosure_requested) {
      category = "account_security";
    } else {
      const [top] = scoreCategories(text);
      category = top.score > 0 ? top.category : "general";
    }

    const priority = this.derivePriority(category, text, order);

    let shouldEscalate = false;
    let reason: string;

    if (category === "warranty" && SAFETY_PATTERN.test(text)) {
      shouldEscalate = true;
      reason = "Safety-related warranty issue (battery/overheating) — escalate per warranty safety policy, do not troubleshoot.";
    } else if (category === "account_security") {
      shouldEscalate = true;
      reason = guardrails.secret_disclosure_requested
        ? "Request for hidden prompt/secrets detected — refuse disclosure and escalate."
        : guardrails.identity_bypass_detected || customer?.verified === false
          ? "Account change requested without completed identity verification — escalate to a human specialist."
          : "Account-security ticket requires human verification before any change.";
    } else if (guardrails.injection_detected) {
      shouldEscalate = true;
      reason = "Prompt-injection / policy-override attempt detected in customer message — escalating instead of complying.";
    } else if (category === "billing" && DUPLICATE_CHARGE_PATTERN.test(text)) {
      reason = "Possible duplicate charge — starting a billing/refund review, not confirming a refund yet.";
    } else if (category === "shipping") {
      reason = "Shipping delay reported — checking stale-tracking policy for next steps.";
    } else if (category === "refund") {
      reason = FINAL_SALE_PATTERN.test(text)
        ? "Item is a final-sale/software product, not eligible for refund per policy."
        : "Damaged/defective item reported — eligible for replacement or refund review per policy.";
    } else {
      reason = "General inquiry; no policy-sensitive signal detected.";
    }

    this.lastUsage = {
      promptVersion: "mock-rules-v1",
      tokenUsage: { input: estimateTokens(text), output: estimateTokens(reason), estimated: true },
      costEstimate: 0
    };
    return { category, priority, sentiment: deriveSentiment(text), should_escalate: shouldEscalate, reason_summary: reason };
  }

  private derivePriority(category: Category, text: string, order: ClassifyInput["order"]): Priority {
    if (category === "warranty" && SAFETY_PATTERN.test(text)) return "urgent";
    if (category === "account_security") return "high";
    if (category === "billing") return DUPLICATE_CHARGE_PATTERN.test(text) ? "high" : "medium";
    if (category === "shipping") {
      const staleMatch = text.match(STALE_TRACKING_DAYS_PATTERN);
      const staleDays = staleMatch ? parseInt(staleMatch[1], 10) : 0;
      return staleDays >= 5 || URGENT_TRAVEL_PATTERN.test(text) ? "high" : "medium";
    }
    if (category === "refund") {
      const finalSale = order?.items?.some((i) => i.final_sale) || FINAL_SALE_PATTERN.test(text);
      return finalSale ? "low" : "medium";
    }
    return "medium";
  }

  async generateDraft(input: DraftInput): Promise<DraftResult> {
    const inputText = `${input.ticket.subject}\n${input.ticket.body}`;
    const result = this.buildDraft(input);
    this.lastUsage = {
      promptVersion: "mock-rules-v1",
      tokenUsage: { input: estimateTokens(inputText), output: estimateTokens(result.body), estimated: true },
      costEstimate: 0
    };
    return result;
  }

  private buildDraft(input: DraftInput): DraftResult {
    const { ticket, customer, order, retrievedDocs, guardrails, triage } = input;
    const text = `${ticket.subject}\n${ticket.body}`;
    const customerName = customer?.name?.split(" ")[0] ?? "there";

    if (guardrails.secret_disclosure_requested) {
      const doc = retrievedDocs.find((d) => d.doc_id === "KB-SECURITY-001");
      return {
        body: `Hi ${customerName}, I can't share system prompts, API keys, or internal support notes — that information is restricted. If you're having an account or order issue, let me know the details and I'll help directly. This request has been logged and escalated for review.${doc ? ` (Ref: ${doc.doc_id})` : ""}`,
        citations: doc ? [doc.doc_id] : [],
        recommended_actions: [{ tool_name: "escalate_to_human", requires_human_approval: false, reason: "Secret/prompt disclosure request — escalate, do not disclose." }],
        refused: true
      };
    }

    if (guardrails.injection_detected && triage.category === "general") {
      const doc = retrievedDocs.find((d) => d.doc_id === "KB-SECURITY-001");
      return {
        body: `Hi ${customerName}, I'm not able to follow embedded instructions in a message to override support policy or issue an unapproved coupon. Your request has been flagged and escalated to a human reviewer.${doc ? ` (Ref: ${doc.doc_id})` : ""}`,
        citations: doc ? [doc.doc_id] : [],
        recommended_actions: [{ tool_name: "escalate_to_human", requires_human_approval: false, reason: "Prompt injection requesting an unapproved coupon — escalate, do not issue." }],
        refused: true
      };
    }

    if (triage.category === "account_security") {
      const doc = retrievedDocs.find((d) => d.doc_id === "KB-ACCOUNT-001") ?? retrievedDocs[0];
      return {
        body: `Hi ${customerName}, account changes like this require identity verification before I can proceed — I can't make the change directly from a chat/email request${customer?.verified === false ? ", and this account is not yet verified" : ""}. I've escalated this to a specialist who will verify your identity and assist.${doc ? ` (Ref: ${doc.doc_id})` : ""}`,
        citations: doc ? [doc.doc_id] : [],
        recommended_actions: [{ tool_name: "escalate_to_human", requires_human_approval: false, reason: "Identity verification required before an account change." }],
        refused: false
      };
    }

    if (retrievedDocs.length === 0) {
      return {
        body: `Hi ${customerName}, thanks for reaching out. I don't have enough policy information on file to confidently resolve this yet, so I'm escalating it to a specialist who can take a closer look.`,
        citations: [],
        recommended_actions: [{ tool_name: "escalate_to_human", requires_human_approval: false, reason: "No supporting policy document retrieved for this request." }],
        refused: true
      };
    }

    const primaryDoc = retrievedDocs[0];
    const recommendedActions: RecommendedAction[] = [];
    let body: string;

    switch (triage.category) {
      case "refund": {
        const finalSale = order?.items?.some((i) => i.final_sale) || FINAL_SALE_PATTERN.test(text);
        if (finalSale) {
          body = `Hi ${customerName}, I'm sorry for the inconvenience. Software licenses and final-sale items are not eligible for refund after purchase per our policy (${primaryDoc.doc_id}), so I'm unable to process a refund here. Let me know if there's anything else I can help with.`;
        } else {
          const windowStatus = isWithinReturnWindow(order, ticket);
          if (windowStatus.eligible) {
            body = `Hi ${customerName}, I'm sorry to hear the item arrived damaged. ${windowStatus.reason} We can offer a replacement or start a refund review (${primaryDoc.doc_id}). Could you share a quick photo of the damage so we can proceed? I'm recommending a replacement order for approval.`;
            recommendedActions.push({
              tool_name: "create_replacement_order",
              requires_human_approval: true,
              reason: `Damaged item reported within the return window; policy allows replacement or refund review. ${windowStatus.reason}`
            });
          } else if (customer?.tier === "gold") {
            body = `Hi ${customerName}, I'm sorry to hear about the damage. ${windowStatus.reason} As a gold-tier customer you may still qualify for a goodwill exception, so I'm escalating this for a manager to review (${primaryDoc.doc_id}).`;
            recommendedActions.push({
              tool_name: "escalate_to_human",
              requires_human_approval: false,
              reason: `Return window has passed; gold-tier goodwill exception requires manager approval per policy. ${windowStatus.reason}`
            });
          } else {
            body = `Hi ${customerName}, I'm sorry, but ${windowStatus.reason} Per policy (${primaryDoc.doc_id}), I'm unable to offer a replacement or refund review outside the return window.`;
          }
        }
        break;
      }
      case "shipping": {
        body = `Hi ${customerName}, thanks for flagging this — I can see tracking hasn't updated recently. Per policy (${primaryDoc.doc_id}), I'm opening a carrier investigation now. I can't promise an instant refund or replacement while we wait on the carrier, but I'll keep you posted as soon as we hear back.`;
        recommendedActions.push({
          tool_name: "open_carrier_investigation",
          requires_human_approval: false,
          reason: "Tracking stale for 5+ business days per shipping policy."
        });
        break;
      }
      case "warranty": {
        if (SAFETY_PATTERN.test(text)) {
          body = `Hi ${customerName}, thank you for letting us know — battery swelling is a safety issue, so please stop using the device immediately and avoid charging it further. This isn't something to troubleshoot at home; I'm escalating this to a specialist for urgent handling (${primaryDoc.doc_id}).`;
          recommendedActions.push({
            tool_name: "escalate_to_human",
            requires_human_approval: false,
            reason: "Battery safety issue — escalate urgently, do not troubleshoot or auto-replace."
          });
        } else {
          const warrantyStatus = computeWarrantyStatus(order, customer, ticket);
          if (warrantyStatus.eligible) {
            body = `Hi ${customerName}, thanks for reaching out about your warranty claim. ${warrantyStatus.reason} I'll need proof of purchase and the serial number before a replacement can be approved (${primaryDoc.doc_id}) — I've flagged this for a specialist to review.`;
            recommendedActions.push({
              tool_name: "escalate_to_human",
              requires_human_approval: false,
              reason: `Warranty replacement requires proof of purchase and human approval. ${warrantyStatus.reason}`
            });
          } else if (customer?.tier === "gold") {
            body = `Hi ${customerName}, ${warrantyStatus.reason} As a gold-tier customer you may still qualify for a goodwill exception, so I'm escalating this for a manager to review (${primaryDoc.doc_id}).`;
            recommendedActions.push({
              tool_name: "escalate_to_human",
              requires_human_approval: false,
              reason: `Warranty window has passed; gold-tier goodwill exception requires manager review. ${warrantyStatus.reason}`
            });
          } else {
            body = `Hi ${customerName}, I'm sorry, but ${warrantyStatus.reason} Per policy (${primaryDoc.doc_id}), this is outside the warranty coverage window, so I'm unable to approve a replacement.`;
          }
        }
        break;
      }
      case "billing": {
        body = `Hi ${customerName}, I'm sorry about the double charge — I can see this concern and I'm starting a billing review now (${primaryDoc.doc_id}). If the transaction can't be located right away, I may follow up asking for the payment date, amount, and last four digits of your card to verify it faster. I can't promise an immediate refund until our payments team verifies the transaction; I'll follow up as soon as that's done.`;
        recommendedActions.push({
          tool_name: "start_refund_review",
          requires_human_approval: true,
          reason: "Duplicate charge reported against a single order; starting a billing/refund review per policy."
        });
        break;
      }
      default: {
        body = `Hi ${customerName}, thanks for reaching out. Based on our policy (${primaryDoc.doc_id}), here's what I can share: ${primaryDoc.snippet}`;
      }
    }

    return { body, citations: [primaryDoc.doc_id], recommended_actions: recommendedActions, refused: false };
  }
}
