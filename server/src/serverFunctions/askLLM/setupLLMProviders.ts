import type { DBSSchemaForInsert } from "@common/publishUtils";
import { getEntries, includes } from "prostgles-types";
import type { DBS } from "../..";
import { prostglesSignupModel } from "./fetchModels";
import { openAIEndpoints } from "./openAIResponses";
import { sayGMProvider } from "./sayGM";

const chatCompletionsProviders = [
  "OpenAI",
  "Ollama",
  "OpenRouter",
  "Prostgles",
  sayGMProvider.id,
] as const;
export const supportsChatCompletions = (provider: string) =>
  includes(chatCompletionsProviders, provider);

export const llmProviderNames = [
  ...chatCompletionsProviders,
  "Anthropic",
  "Google",
  "Hetzner",
  "Custom",
] as const;
export type LLMProviderName = (typeof llmProviderNames)[number];

/**
 * https://www.anthropic.com/pricing#api
 * https://ai.google.dev/gemini-api/docs/pricing
 * https://platform.openai.com/docs/pricing
 */
export const setupLLMProviders = async (dbs: DBS) => {
  /** In case of stale schema update */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (!dbs.llm_providers) return;
  if (!(await dbs.llm_providers.findOne())) {
    const providers = {
      OpenAI: {
        api_pricing_url: "https://platform.openai.com/docs/pricing",
        api_docs_url: "https://platform.openai.com/docs/api-reference",
        api_url: openAIEndpoints.responses,
        logo_url: "/logos/openai.svg",
        llm_models: [],
      },
      Anthropic: {
        api_url: "https://api.anthropic.com/v1/messages",
        api_docs_url: "https://docs.anthropic.com/en/api/getting-started",
        api_pricing_url: "https://www.anthropic.com/pricing#api",
        logo_url: "/logos/anthropic.svg",
        extra_body: {
          max_tokens: 16_000,
        },
        llm_models: [],
      },
      Google: {
        api_pricing_url: "https://ai.google.dev/gemini-api/docs/pricing",
        api_docs_url: "https://ai.google.dev/gemini-api/docs",
        api_url:
          "https://generativelanguage.googleapis.com/v1beta/models/$MODEL:generateContent?key=$KEY",
        logo_url: "/logos/google.svg",
        llm_models: [],
      },
      Hetzner: {
        api_url: "https://inference.hetzner.com/api/v1/chat/completions",
        api_docs_url: "https://experiments.hetzner.com/docs/inference",
        logo_url: "/logos/hetzner.svg",
        llm_models: [],
      },
      Ollama: {
        api_url: "http://localhost:11434/v1/chat/completions",
        api_docs_url: "https://github.com/ollama/ollama/blob/main/docs/api.md",
        logo_url: "/logos/ollama.svg",
        llm_models: [
          {
            name: "qwen2.5-coder:7b-instruct",
            context_length: 128_000,
            mcp_tool_support: true,
          },
          {
            name: "deepseek-r1:8b",
            context_length: 128_000,
          },
          {
            name: "llama3.1:8b",
            context_length: 128_000,
            mcp_tool_support: true,
          },
          {
            name: "gemma3",
            context_length: 128_000,
            mcp_tool_support: true,
          },
          {
            name: "qwen2.5vl",
            context_length: 128_000,
            mcp_tool_support: true,
          },
        ],
        extra_body: {
          think: false,
          stream: false,
        },
      },
      OpenRouter: {
        api_url: "https://openrouter.ai/api/v1/chat/completions",
        api_docs_url: "https://openrouter.ai/docs/quickstart",
        api_pricing_url:
          "https://openrouter.ai/docs/api-reference/list-available-models",
        extra_body: {
          max_tokens: 16_000,
        },
        logo_url: "/logos/openrouter.svg",
        llm_models: [
          {
            name: "deepseek/deepseek-r1:free",
            pricing_info: null,
            model_created: "2025-03-07 12:19:04.913961",
          },
        ],
      },
      Prostgles: {
        api_url: "https://cloud.prostgles.com/api/v1",
        logo_url: "/v2.svg",
        llm_models: [prostglesSignupModel],
      },
      [sayGMProvider.id]: { ...sayGMProvider, llm_models: [] },
      Custom: {
        api_url: "",
        api_docs_url: "",
        api_pricing_url: "",
        logo_url: "/icons/CloudQuestionOutline.svg",
        llm_models: [],
      },
    } satisfies Record<
      LLMProviderName,
      Omit<DBSSchemaForInsert["llm_providers"], "id"> & {
        llm_models: Omit<DBSSchemaForInsert["llm_models"], "provider_id">[];
      }
    >;
    await dbs.llm_providers.insertMany(
      getEntries(providers).map(([id, provider]) => ({ id, ...provider })),
    );
  } else {
    await dbs.llm_providers.insert(sayGMProvider, { onConflict: "DoNothing" });
    await dbs.llm_providers.update(
      { id: "OpenAI", api_url: openAIEndpoints.chatCompletions },
      { api_url: openAIEndpoints.responses },
    );
  }
};
