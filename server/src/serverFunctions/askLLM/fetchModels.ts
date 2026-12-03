import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import { llmModelKey } from "@common/llmUtils";
import {
  API_ENDPOINTS,
  PROSTGLES_ASK_LLM_PATH,
  PROSTGLES_LLM_METHOD,
} from "@common/utils";
import { getKeys, isDefined, isObject, pickKeys } from "prostgles-types";
import type { DBS } from "../..";
import { refreshOpenAIModelMetadata } from "./refreshOpenAIModelMetadata";
import { openAIEndpoints } from "./openAIResponses";
import { getSayGMModel, sayGMProvider } from "./sayGM";

export const credentialOrderBy = [
  { key: "is_default", asc: false },
  { key: "id", asc: true },
] satisfies NonNullable<
  Parameters<DBS["llm_credentials"]["find"]>[1]
>["orderBy"];

export const fetchModelsForCredentials = async (
  dbs: DBS,
  findPreferredChatModel?: () => Promise<DBSSchema["llm_models"] | undefined>,
  credentialFilter: Parameters<DBS["llm_credentials"]["find"]>[0] = {},
) => {
  const credentials = await dbs.llm_credentials.find(credentialFilter, {
    orderBy: credentialOrderBy,
  });
  for (const credential of credentials) {
    await fetchModels(dbs, credential);
    const preferredChatModel = await findPreferredChatModel?.();
    if (preferredChatModel) return preferredChatModel;
  }
};

export const fetchModels = async (
  dbs: Pick<DBS, "llm_providers" | "llm_models">,
  credential: Pick<
    DBSSchema["llm_credentials"],
    "provider_id" | "api_key" | "extra_headers"
  >,
) => {
  const provider = await dbs.llm_providers.findOne({
    id: credential.provider_id,
  });
  if (!provider) throw "Provider not found";

  const { api_key } = credential;
  const modelsUrl = new URL(
    provider.api_url.replace("$KEY", encodeURIComponent(api_key)),
  );
  /* Free signup publishes a chat method with a fixed model. Check access through its REST schema. */
  const usesSignupMethod =
    provider.id === "Prostgles" &&
    modelsUrl.pathname === PROSTGLES_ASK_LLM_PATH;
  modelsUrl.pathname =
    usesSignupMethod ?
      `${API_ENDPOINTS.REST}/schema`
    : (LLM_MODELS_PATHS[provider.id] ??
      modelsUrl.pathname.replace("/chat/completions", "/models"));
  if (provider.id === sayGMProvider.id) {
    modelsUrl.searchParams.set("api_shape", "chat.completions");
  }
  const headers = new Headers({
    "Content-Type": "application/json",
    ...(provider.id === "Anthropic" ?
      { "x-api-key": api_key, "anthropic-version": "2023-06-01" }
    : provider.id === "Google" ? {}
    : api_key ? { Authorization: `Bearer ${api_key}` }
    : {}),
  });
  for (const extraHeaders of [
    provider.extra_headers,
    credential.extra_headers,
  ]) {
    new Headers(extraHeaders ?? {}).forEach((value, name) =>
      headers.set(name, value),
    );
  }
  const response = await fetch(modelsUrl, {
    headers,
    method: usesSignupMethod ? "POST" : "GET",
  });
  if (!response.ok) {
    const responseText = await response
      .text()
      .catch(() => "Could not read response text");
    throw new Error(`Failed to fetch models: ${responseText}`);
  }

  const requestData: unknown = await response.json();
  if (usesSignupMethod) {
    if (
      !isObject(requestData) ||
      !Array.isArray(requestData.methods) ||
      !requestData.methods.some(
        (method: unknown) =>
          isObject(method) && method.name === PROSTGLES_LLM_METHOD,
      )
    ) {
      throw new Error(`Credential cannot access ${PROSTGLES_LLM_METHOD}`);
    }
    await dbs.llm_models.insert(
      { provider_id: provider.id, ...prostglesSignupModel },
      { onConflict: "DoNothing" },
    );
    return;
  }
  const models: unknown =
    isObject(requestData) ?
      requestData[provider.id === "Google" ? "models" : "data"]
    : undefined;
  if (!Array.isArray(models)) {
    throw new Error("Unexpected response format: expected an array of models");
  }
  const fetchedModels = models
    .map((model: unknown) => getFetchedModel(model, provider.id))
    .filter(isDefined);
  if (!fetchedModels.length) return;
  const isOpenRouter = provider.id === "OpenRouter";
  const refreshCatalog = isOpenRouter || provider.id === sayGMProvider.id;
  const unranked = isOpenRouter ? null : undefined;
  const modelRows = fetchedModels.map((model) => {
    const getRank = (ranking: string[]) =>
      ranking.findIndex((namePart) => {
        const latestNamePart = `${namePart}-latest`;
        const useLatestAlias =
          isOpenRouter &&
          fetchedModels.some(({ name }) => name.endsWith(latestNamePart));
        return model.name.includes(useLatestAlias ? latestNamePart : namePart);
      });
    const chatRank = getRank(CHAT_MODEL_RANKING);
    const agentRank = getRank(AGENTIC_MODEL_RANKING);
    return {
      ...model,
      chat_suitability_rank: chatRank >= 0 ? chatRank : unranked,
      agent_suitability_rank: agentRank >= 0 ? agentRank : unranked,
    } satisfies DBSSchemaForInsert["llm_models"];
  });
  if (!refreshCatalog) {
    /* Native listings supply initial metadata that administrators can edit. */
    await dbs.llm_models.insertMany(modelRows, { onConflict: "DoNothing" });
  }
  const batches = new Map<string, typeof fetchedModels>();
  for (const model of modelRows) {
    const refresh = pickKeys(model, [
      "chat_suitability_rank",
      "agent_suitability_rank",
      "model_created",
    ]);
    const fields = getKeys(refresh);
    if (!refreshCatalog && !fields.length) continue;
    /* An omitted rank or timestamp must survive even if a sibling row supplies it. */
    const key = fields.join(",");
    const batch = batches.get(key) ?? [];
    batch.push(
      refreshCatalog ? model : { ...pickKeys(model, llmModelKey), ...refresh },
    );
    batches.set(key, batch);
  }
  for (const batch of batches.values()) {
    await dbs.llm_models.insertMany(batch, {
      onConflict: {
        action: "DoUpdate",
        conflictColumns: llmModelKey,
        missingColumns: "useInsertDefault",
      },
    });
  }
  if (
    provider.id === "OpenAI" &&
    modelsUrl.origin === new URL(openAIEndpoints.responses).origin
  ) {
    await refreshOpenAIModelMetadata(
      dbs.llm_models,
      modelRows.map(({ name }) => name),
    );
  }
};

const getFetchedModel = (
  model: unknown,
  providerId: string,
): DBSSchemaForInsert["llm_models"] | undefined => {
  if (!isObject(model))
    throw new Error("Unexpected response format: expected a model object");
  const modelName: unknown = providerId === "Google" ? model.name : model.id;
  if (typeof modelName !== "string" || !modelName) {
    throw new Error("Unexpected response format: expected a model identifier");
  }
  const name =
    providerId === "Google" ? modelName.replace("models/", "") : modelName;
  if (providerId === sayGMProvider.id) return getSayGMModel(model, name);
  const contextLength: unknown =
    providerId === "Google" ? model.inputTokenLimit : model.max_model_len;
  const modelRow = {
    name,
    provider_id: providerId,
    ...(typeof contextLength === "number" ?
      { context_length: contextLength }
    : {}),
  };
  if (providerId === "OpenAI") {
    if (model.shutdown_date) return;
    return {
      ...modelRow,
      ...(typeof model.created === "number" && {
        model_created: new Date(model.created * 1_000).toISOString(),
      }),
    };
  }
  if (providerId !== "OpenRouter") return modelRow;

  const openRouterModel = model as OpenRouterModelInfo;
  const { prompt, completion, input_cache_read, input_cache_write } =
    openRouterModel.pricing;
  const maxCompletionTokens =
    openRouterModel.top_provider.max_completion_tokens;
  return {
    ...modelRow,
    pricing_info: {
      input: Number(prompt || "0") * 1e6,
      output: Number(completion || "0") * 1e6,
      cachedInput: Number(input_cache_read || "0") * 1e6,
      cachedOutput: Number(input_cache_write || "0") * 1e6,
    },
    architecture: openRouterModel.architecture ?? null,
    supported_parameters: openRouterModel.supported_parameters,
    context_length: openRouterModel.context_length,
    max_completion_tokens: maxCompletionTokens ?? 0,
    mcp_tool_support: openRouterModel.supported_parameters.includes("tools"),
    extra_body:
      maxCompletionTokens ?
        { max_tokens: Math.min(9_000, maxCompletionTokens) }
      : null,
    model_created: new Date(openRouterModel.created * 1e3).toISOString(),
  };
};

export const DEFAULT_AGENT_MODEL = "luna";
export const prostglesSignupModel = {
  name: `${DEFAULT_AGENT_MODEL}-latest`,
  mcp_tool_support: true,
};

export const CHEAPER_AGENTIC_MODEL_RANKING = [
  DEFAULT_AGENT_MODEL,
  "claude-haiku",
  "claude-sonnet",
  "qwen3.5-flash",
  "kimi-k2.5-0127",
  "minimax-m2.5",
];

export const AGENTIC_MODEL_RANKING = [
  "codex",
  "claude-sonnet",
  "qwen3.5-397b-a17b",
  "kimi-k2-thinking",
  "glm-4.7",
  "glm-5",
  "deepseek-reasoner",
  ...CHEAPER_AGENTIC_MODEL_RANKING,
];

const CHAT_MODEL_RANKING = [
  DEFAULT_AGENT_MODEL,
  "terra",
  "sol",
  "codex",
  "qwen3.5-397b-a17b",
  "claude-haiku",
  "claude-sonnet",
  "kimi-k2-thinking",
  "glm-5.1",
  "glm-4.7",
];

const LLM_MODELS_PATHS: Record<string, string | undefined> = {
  OpenAI: "/v1/models",
  Ollama: "/v1/models",
  Hetzner: "/api/v1/models",
  Google: "/v1beta/models",
  Anthropic: "/v1/models",
  Prostgles: "/api/v1/models",
  OpenRouter: "/api/v1/models/user",
};

type OpenRouterModelInfo = {
  created: number;
  context_length: number;
  architecture: DBSSchema["llm_models"]["architecture"];
  supported_parameters: string[];
  pricing: {
    prompt: string;
    completion: string;
    input_cache_read: string | undefined;
    input_cache_write: string | undefined;
  };
  top_provider: { max_completion_tokens: number | null };
};
