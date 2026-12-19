import type { ModelSettings } from "@openai/agents";

/*
 * Which OpenAI model Sova runs on, with what settings, and what a run costs. Server only.
 * OPENAI_MODEL overrides the choice; OPENAI_REASONING_EFFORT the effort.
 */

/*
 * Chosen 2026-12-19 by running the script's six routes (specialist, conventional, other-property
 * equity, refinance, refinance decline, outside-area decline) twice per model:
 *   gpt-6-luna     12/12 correct, 0 lines patched, 0 repeated questions, 4.6s a turn, ~$0.004 a chat
 *   gpt-5.6-luna   12/12 correct, 9 turns needed a script line added back, 5.8s, ~$0.008
 *   gpt-5.4-nano   11/12 correct, more drift, 5.0s, ~$0.011
 *   gpt-6.1-terra / gpt-6.2-sol   no more accurate on this task, slower, 5-10x the cost
 * The code decides the script, so a small fast model is enough; it only has to listen and phrase.
 */
export const DEFAULT_MODEL = "gpt-6-luna";

export const SOVA_MODEL = process.env.OPENAI_MODEL || DEFAULT_MODEL;

// USD per 1M tokens, standard tier. Source: developers.openai.com/api/docs/pricing (checked 2026-12-19).
export const PRICES: Record<string, { input: number; cachedInput: number; output: number }> = {
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, output: 0.5 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, output: 5 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, output: 10 },
  "gpt-5.6-luna": { input: 0.2, cachedInput: 0.02, output: 1.2 },
  "gpt-5.6-terra": { input: 2, cachedInput: 0.2, output: 12 },
  "gpt-5.4-mini": { input: 0.75, cachedInput: 0.075, output: 4.5 },
  "gpt-5.4-nano": { input: 0.2, cachedInput: 0.02, output: 1.25 },
};

const isReasoningModel = (model: string) => {
  const version = /^gpt-(\d+)/.exec(model);
  return (version !== null && Number(version[1]) >= 5) || /^o\d/.test(model);
};

// A little reasoning keeps the model on the script; low verbosity keeps replies short.
export function settingsFor(model: string): ModelSettings {
  if (!isReasoningModel(model)) return {};
  const effort = (process.env.OPENAI_REASONING_EFFORT || "low") as NonNullable<ModelSettings["reasoning"]>["effort"];
  return { reasoning: { effort }, text: { verbosity: "low" } };
}

export type RunUsage = { requests: number; inputTokens: number; cachedTokens: number; outputTokens: number; costUsd: number | null };

export function costOf(model: string, usage: Omit<RunUsage, "costUsd">): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const uncached = usage.inputTokens - usage.cachedTokens;
  return (uncached * price.input + usage.cachedTokens * price.cachedInput + usage.outputTokens * price.output) / 1_000_000;
}
