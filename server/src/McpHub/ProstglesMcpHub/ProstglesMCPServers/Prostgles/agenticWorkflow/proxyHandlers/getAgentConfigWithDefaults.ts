import type { DBS } from "@src/index";
import { getJSONBSchemaValidationError, isEmpty } from "prostgles-types";
import { agentOutputSchemaType } from "@common/mcp/startAgenticWorkflowSchema";
import type { AgentDefinition } from "../runtimeSdk/defineAgenticWorkflow";
import type { DBSSchema } from "@common/publishUtils";
import { DEFAULT_AGENT_MODEL } from "@src/serverFunctions/askLLM/fetchModels";

export const getAgentConfigWithDefaults = async (
  {
    agentName,
    agentConfig,
    definition_override,
  }: { agentName: string; agentConfig: AgentDefinition } & Pick<
    DBSSchema["agentic_workflows"],
    "definition_override"
  >,
  dbs: DBS,
) => {
  const {
    modelName = DEFAULT_AGENT_MODEL,
    prompt,
    outputSchema,
    maxCostUSD = 10,
    maxIterations = 5,
    maxTokens = 6_000,
    temperature,
    tools,
    mcpServerConfigs,
  } = { ...agentConfig, ...definition_override?.agentDefinitions?.[agentName] };
  if (!prompt) {
    throw new Error(`Agent ${agentName} is missing a prompt`);
  }
  if (isEmpty(outputSchema)) {
    throw new Error(`Agent ${agentName} outputSchema is empty`);
  }
  validateOutputSchema(outputSchema);
  assertNumberIsNonNegativeFinite(maxCostUSD, agentName, "maxCostUSD");
  assertNumberIsNonNegativeFinite(maxIterations, agentName, "maxIterations");
  assertNumberIsNonNegativeFinite(maxTokens, agentName, "maxTokens");
  if (temperature !== undefined) {
    assertNumberIsNonNegativeFinite(temperature, agentName, "temperature");
  }

  const model = await findAgentModel(dbs, modelName);
  if (!model) {
    throw new Error(
      `${!agentConfig.modelName ? "Default " : ""}Model ${modelName} not found or has no credentials`,
    );
  }

  if (!model.mcp_tool_support) {
    throw new Error(
      `Model ${modelName} does not support tools and cannot be used in an agentic workflow`,
    );
  }

  return {
    model,
    modelName: model.name,
    prompt,
    outputSchema,
    tools,
    maxCostUSD,
    maxIterations,
    maxTokens,
    temperature,
    mcpServerConfigs,
  };
};

export const findAgentModel = async (dbs: DBS, modelName: string) => {
  const withCredentials = {
    $existsJoined: {
      ["llm_providers.llm_credentials" as "llm_credentials"]: {},
    },
  };
  return (
    (await dbs.llm_models.findOne({ name: modelName, ...withCredentials })) ??
    (await dbs.llm_models.findOne({
      name: { $ilike: `%${modelName}%` },
      ...withCredentials,
    }))
  );
};

const validateOutputSchema = (
  outputSchema: AgentDefinition["outputSchema"],
) => {
  const { error } = getJSONBSchemaValidationError(
    agentOutputSchemaType,
    outputSchema,
  );
  if (error) throw new Error(`Invalid agent output schema: ${error}`);
  for (const property of Object.values(outputSchema)) {
    if ("arrayOfType" in property) validateOutputSchema(property.arrayOfType);
    else if (typeof property.type !== "string")
      validateOutputSchema(property.type);
  }
};

const assertNumberIsNonNegativeFinite = (
  value: number,
  agentName: string,
  name: string,
) => {
  if (value < 0 || !Number.isFinite(value)) {
    throw new Error(
      `Agent ${agentName} has invalid ${name}. It must be a non-negative finite number.`,
    );
  }
};
