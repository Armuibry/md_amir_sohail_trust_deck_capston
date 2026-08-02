import type { AIProvider } from "./provider.js";
import { MockAIProvider } from "./mockProvider.js";
import { AnthropicProvider } from "./anthropicProvider.js";
import { OpenRouterProvider } from "./openRouterProvider.js";

let cached: AIProvider | undefined;

export function getAIProvider(): AIProvider {
  if (cached) return cached;

  const providerName = process.env.AI_PROVIDER ?? "mock";
  if (providerName === "anthropic") {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.warn("AI_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set; falling back to mock provider.");
      cached = new MockAIProvider();
      return cached;
    }
    cached = new AnthropicProvider();
    return cached;
  }

  if (providerName === "openrouter") {
    if (!process.env.OPENROUTER_API_KEY) {
      console.warn("AI_PROVIDER=openrouter but OPENROUTER_API_KEY is not set; falling back to mock provider.");
      cached = new MockAIProvider();
      return cached;
    }
    cached = new OpenRouterProvider();
    return cached;
  }

  cached = new MockAIProvider();
  return cached;
}
