import Anthropic from "@anthropic-ai/sdk";
import type { AIProvider, ClassifyInput, DraftInput, UsageInfo } from "./provider.js";
import type { DraftResult, TriageResult } from "../types/index.js";
import { MockAIProvider } from "./mockProvider.js";
import { SYSTEM_PROMPT, VALID_CATEGORIES, VALID_PRIORITIES, VALID_SENTIMENTS, buildClassifyPrompt, buildDraftPrompt } from "./prompts.js";

// Illustrative per-token pricing for cost_estimate — update to match your actual Anthropic plan.
const PRICE_PER_1K_INPUT_TOKENS_USD = 0.003;
const PRICE_PER_1K_OUTPUT_TOKENS_USD = 0.015;

/** Falls back to the deterministic mock provider whenever the model output can't be parsed safely. */
export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic";
  readonly modelName: string;
  private client: Anthropic;
  private fallback = new MockAIProvider();
  private lastUsage: UsageInfo | undefined;

  constructor() {
    this.modelName = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5";
    this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }

  getLastUsage(): UsageInfo | undefined {
    return this.lastUsage;
  }

  private recordUsage(message: Anthropic.Message): void {
    const input = message.usage?.input_tokens ?? 0;
    const output = message.usage?.output_tokens ?? 0;
    this.lastUsage = {
      promptVersion: "anthropic-v1",
      tokenUsage: { input, output, estimated: false },
      costEstimate:
        Math.round(((input / 1000) * PRICE_PER_1K_INPUT_TOKENS_USD + (output / 1000) * PRICE_PER_1K_OUTPUT_TOKENS_USD) * 100000) / 100000
    };
  }

  async classify(input: ClassifyInput): Promise<TriageResult> {
    const prompt = buildClassifyPrompt(input);

    try {
      const message = await this.client.messages.create({
        model: this.modelName,
        max_tokens: 400,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt }]
      });
      this.recordUsage(message);
      const parsed = this.extractJson(message);
      if (
        parsed &&
        VALID_CATEGORIES.includes(parsed.category) &&
        VALID_PRIORITIES.includes(parsed.priority) &&
        VALID_SENTIMENTS.includes(parsed.sentiment) &&
        typeof parsed.should_escalate === "boolean" &&
        typeof parsed.reason_summary === "string"
      ) {
        return parsed as TriageResult;
      }
      console.warn("AnthropicProvider.classify: unparseable/invalid response, falling back to mock provider.");
      const fallbackResult = await this.fallback.classify(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    } catch (err) {
      console.error("AnthropicProvider.classify error, falling back to mock provider:", err);
      const fallbackResult = await this.fallback.classify(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    }
  }

  async generateDraft(input: DraftInput): Promise<DraftResult> {
    const prompt = buildDraftPrompt(input);

    try {
      const message = await this.client.messages.create({
        model: this.modelName,
        max_tokens: 800,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt }]
      });
      this.recordUsage(message);
      const parsed = this.extractJson(message);
      const validDocIds = new Set(input.retrievedDocs.map((d) => d.doc_id));
      if (parsed && typeof parsed.body === "string" && Array.isArray(parsed.citations)) {
        return {
          body: parsed.body,
          citations: (parsed.citations as string[]).filter((id) => validDocIds.has(id)),
          recommended_actions: Array.isArray(parsed.recommended_actions) ? parsed.recommended_actions : [],
          refused: !!parsed.refused
        };
      }
      console.warn("AnthropicProvider.generateDraft: unparseable/invalid response, falling back to mock provider.");
      const fallbackResult = await this.fallback.generateDraft(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    } catch (err) {
      console.error("AnthropicProvider.generateDraft error, falling back to mock provider:", err);
      const fallbackResult = await this.fallback.generateDraft(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private extractJson(message: Anthropic.Message): any {
    const textBlock = message.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") return undefined;
    const match = textBlock.text.match(/\{[\s\S]*\}/);
    if (!match) return undefined;
    try {
      return JSON.parse(match[0]);
    } catch {
      return undefined;
    }
  }
}
