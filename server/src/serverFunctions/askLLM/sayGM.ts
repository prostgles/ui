import type { DBSSchemaForInsert } from "@common/publishUtils";
import { isObject } from "prostgles-types";

export const sayGMProvider = {
  id: "SayGM",
  api_url: "https://api.saygm.com/v1/chat/completions",
  api_docs_url: "https://docs.saygm.com/api/overview/",
  api_pricing_url: "https://saygm.com/pricing",
  logo_url: "/logos/saygm.svg",
} as const satisfies DBSSchemaForInsert["llm_providers"];

export const getSayGMModel = (
  model: Record<string, unknown>,
  name: string,
): DBSSchemaForInsert["llm_models"] | undefined => {
  if (model.available !== true) return;
  const { capabilities, pricing } = model;
  const rates: unknown =
    isObject(pricing) && pricing.unit === "ndollars_per_mtok" ?
      pricing.dimensions
    : undefined;
  return {
    name,
    provider_id: sayGMProvider.id,
    mcp_tool_support: isObject(capabilities) && capabilities.tools === true,
    pricing_info:
      (
        isObject(rates) &&
        typeof rates.input_per_mtok_ndollars === "number" &&
        typeof rates.output_per_mtok_ndollars === "number"
      ) ?
        {
          input: rates.input_per_mtok_ndollars / 1e9,
          output: rates.output_per_mtok_ndollars / 1e9,
          ...(typeof rates.cache_read_per_mtok_ndollars === "number" && {
            cachedInput: rates.cache_read_per_mtok_ndollars / 1e9,
          }),
        }
      : null,
  };
};
