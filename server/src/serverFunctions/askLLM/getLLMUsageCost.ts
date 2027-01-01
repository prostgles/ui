import type { DBSSchema } from "@common/publishUtils";
import type {
  AnthropicChatCompletionResponse,
  GoogleGeminiChatCompletionResponse,
  OpenAIChatCompletionResponse,
} from "./LLMResponseTypes";

export const getLLMUsageCost = (
  model: DBSSchema["llm_models"],
  meta:
    | { type: "OpenAI"; meta: Pick<OpenAIChatCompletionResponse, "usage"> }
    | {
        type: "Gemini";
        meta: Pick<GoogleGeminiChatCompletionResponse, "usageMetadata">;
      }
    | {
        type: "Anthropic";
        meta: Pick<AnthropicChatCompletionResponse, "usage">;
      },
) => {
  const cacheReadTokens =
    meta.type === "OpenAI" ?
      (meta.meta.usage?.prompt_tokens_details?.cached_tokens ?? 0)
    : meta.type === "Anthropic" ? meta.meta.usage.cache_read_input_tokens
    : 0;
  const cacheWriteTokens =
    meta.type === "OpenAI" ?
      (meta.meta.usage?.prompt_tokens_details?.cache_write_tokens ?? 0)
    : meta.type === "Anthropic" ? meta.meta.usage.cache_creation_input_tokens
    : 0;

  const inputTokens =
    meta.type === "Gemini" ? meta.meta.usageMetadata.promptTokenCount
      /**
       * https://community.openai.com/t/will-cached-prompt-be-charged-in-each-api-call/977999/2
       */
    : meta.type === "OpenAI" ?
      (meta.meta.usage?.prompt_tokens ?? 0) - cacheReadTokens - cacheWriteTokens
    : meta.meta.usage.input_tokens;
  const outputTokens =
    meta.type === "Gemini" ? meta.meta.usageMetadata.candidatesTokenCount
    : meta.type === "OpenAI" ? (meta.meta.usage?.completion_tokens ?? 0)
    : meta.meta.usage.output_tokens;

  const total_tokens =
    cacheReadTokens + cacheWriteTokens + inputTokens + outputTokens;

  const cost = getLlmMessageCost(model, {
    cacheReadTokens,
    cacheWriteTokens,
    inputTokens,
    outputTokens,
  });
  return { cost, total_tokens };
};

export const getLlmMessageCost = (
  model: DBSSchema["llm_models"],
  message: {
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cacheWrite12hTokens?: number;
    inputTokens: number;
    outputTokens: number;
  },
) => {
  if (!model.pricing_info) return;
  const { cacheReadTokens, cacheWriteTokens, inputTokens, outputTokens } =
    message;
  const { threshold } = model.pricing_info;
  const promptTokens = inputTokens + cacheReadTokens + cacheWriteTokens;
  const rates =
    threshold && promptTokens > threshold.tokenLimit ?
      threshold
    : model.pricing_info;
  const cachedInput = rates.cachedInput ?? model.pricing_info.cachedInput ?? 0;
  const cachedOutput = rates.cachedOutput ?? model.pricing_info.cachedOutput;
  /* OpenAI charges twice the standard cache-write rate for the 12-hour lifetime. */
  const writeCost =
    cachedOutput === undefined ?
      cacheWriteTokens * (model.provider_id === "OpenAI" ? rates.input : 0)
    : cachedOutput * (cacheWriteTokens + (message.cacheWrite12hTokens ?? 0));
  return (
    (rates.input * inputTokens +
      rates.output * outputTokens +
      cachedInput * cacheReadTokens +
      writeCost) /
    1e6
  );
};
