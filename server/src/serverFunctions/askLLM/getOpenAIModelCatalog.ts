import type { DBSSchemaForInsert } from "@common/publishUtils";
import { isObject } from "prostgles-types";

export const openAIModelMetadataFields = {
  pricing_info: 1,
  mcp_tool_support: 1,
  context_length: 1,
  max_completion_tokens: 1,
} as const;
type ModelMetadata = Pick<
  DBSSchemaForInsert["llm_models"],
  keyof typeof openAIModelMetadataFields
>;

/** OpenAI lists accessible model IDs. Models.dev publishes their native USD rates per million tokens. */
export const getOpenAIModelCatalog = async (): Promise<
  Map<string, ModelMetadata>
> => {
  const catalog = new Map<string, ModelMetadata>();
  try {
    const response = await fetch("https://models.dev/api.json", {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data: unknown = await response.json();
    if (
      !isObject(data) ||
      !isObject(data.openai) ||
      !isObject(data.openai.models)
    )
      throw new Error("Missing OpenAI model catalog");
    for (const [name, model] of Object.entries<unknown>(data.openai.models)) {
      if (!isObject(model) || model.id !== name) continue;
      const { cost, limit, tool_call } = model;
      const pricing = getPricing(cost);
      catalog.set(name, {
        ...(pricing && { pricing_info: pricing }),
        ...(typeof tool_call === "boolean" && {
          mcp_tool_support: tool_call && (!model.type || model.type === "chat"),
        }),
        ...(isObject(limit) &&
          isTokenLimit(limit.context) && { context_length: limit.context }),
        ...(isObject(limit) &&
          isTokenLimit(limit.output) && {
            max_completion_tokens: limit.output,
          }),
      });
    }
  } catch (error) {
    console.warn("OpenAI model metadata unavailable:", error);
  }
  return catalog;
};

const getPricing = (cost: unknown): ModelMetadata["pricing_info"] => {
  const base = getTokenRates(cost);
  if (!base || !isObject(cost) || !Array.isArray(cost.tiers)) return base;
  for (const tier of cost.tiers as unknown[]) {
    if (!isObject(tier) || !isObject(tier.tier) || tier.tier.type !== "context")
      continue;
    const rates = getTokenRates(tier);
    if (rates && isTokenLimit(tier.tier.size))
      return { ...base, threshold: { ...rates, tokenLimit: tier.tier.size } };
  }
  return base;
};

const isTokenLimit = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isRate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const getTokenRates = (cost: unknown) => {
  if (!isObject(cost) || !isRate(cost.input) || !isRate(cost.output)) return;
  return {
    input: cost.input,
    output: cost.output,
    ...(isRate(cost.cache_read) && { cachedInput: cost.cache_read }),
    ...(isRate(cost.cache_write) && { cachedOutput: cost.cache_write }),
  };
};
