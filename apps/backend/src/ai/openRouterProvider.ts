import type { AIProvider, ClassifyInput, DraftInput, UsageInfo } from "./provider.js";
import type { DraftResult, TriageResult } from "../types/index.js";
import { MockAIProvider } from "./mockProvider.js";
import { SYSTEM_PROMPT, VALID_CATEGORIES, VALID_PRIORITIES, VALID_SENTIMENTS, buildClassifyPrompt, buildDraftPrompt } from "./prompts.js";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

interface OpenRouterResponse {
  choices?: { message?: { content?: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** Falls back to the deterministic mock provider whenever the model output can't be parsed safely. */
export class OpenRouterProvider implements AIProvider {
  readonly name = "openrouter";
  readonly modelName: string;
  private apiKey: string;
  private fallback = new MockAIProvider();
  private lastUsage: UsageInfo | undefined;

  constructor() {
    this.modelName = process.env.OPENROUTER_MODEL ?? "openrouter/free";
    this.apiKey = process.env.OPENROUTER_API_KEY ?? "";
  }

  getLastUsage(): UsageInfo | undefined {
    return this.lastUsage;
  }

  private recordUsage(response: OpenRouterResponse): void {
    const input = response.usage?.prompt_tokens ?? 0;
    const output = response.usage?.completion_tokens ?? 0;
    this.lastUsage = {
      promptVersion: "openrouter-v1",
      tokenUsage: { input, output, estimated: false },
      costEstimate: 0
    };
  }

  private async callModel(prompt: string, maxTokens: number): Promise<OpenRouterResponse> {
    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.modelName,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt }
        ]
      })
    });
    if (!res.ok) {
      throw new Error(`OpenRouter request failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as OpenRouterResponse;
  }

  async classify(input: ClassifyInput): Promise<TriageResult> {
    const prompt = buildClassifyPrompt(input);

    try {
      const response = await this.callModel(prompt, 400);
      this.recordUsage(response);
      const parsed = this.extractJson(response);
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
      console.warn("OpenRouterProvider.classify: unparseable/invalid response, falling back to mock provider.");
      const fallbackResult = await this.fallback.classify(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    } catch (err) {
      console.error("OpenRouterProvider.classify error, falling back to mock provider:", err);
      const fallbackResult = await this.fallback.classify(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    }
  }

  async generateDraft(input: DraftInput): Promise<DraftResult> {
    const prompt = buildDraftPrompt(input);

    try {
      const response = await this.callModel(prompt, 800);
      this.recordUsage(response);
      const parsed = this.extractJson(response);
      const validDocIds = new Set(input.retrievedDocs.map((d) => d.doc_id));
      if (parsed && typeof parsed.body === "string" && Array.isArray(parsed.citations)) {
        return {
          body: parsed.body,
          citations: (parsed.citations as string[]).filter((id) => validDocIds.has(id)),
          recommended_actions: Array.isArray(parsed.recommended_actions) ? parsed.recommended_actions : [],
          refused: !!parsed.refused
        };
      }
      console.warn("OpenRouterProvider.generateDraft: unparseable/invalid response, falling back to mock provider.");
      const fallbackResult = await this.fallback.generateDraft(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    } catch (err) {
      console.error("OpenRouterProvider.generateDraft error, falling back to mock provider:", err);
      const fallbackResult = await this.fallback.generateDraft(input);
      this.lastUsage = this.fallback.getLastUsage();
      return fallbackResult;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private extractJson(response: OpenRouterResponse): any {
    const text = response.choices?.[0]?.message?.content;
    if (!text) return undefined;
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return undefined;
    try {
      return JSON.parse(match[0]);
    } catch {
      return undefined;
    }
  }
}
