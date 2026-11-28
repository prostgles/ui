import { isDeepStrictEqual } from "node:util";
import { getKeys, isObject, pickKeys } from "prostgles-types";
import type { DBS } from "../..";
import {
  getOpenAIModelCatalog,
  openAIModelMetadataFields,
} from "./getOpenAIModelCatalog";

export const refreshOpenAIModelMetadata = async (
  models: DBS["llm_models"],
  availableNames: string[],
) => {
  const catalog = await getOpenAIModelCatalog();
  const names = availableNames.filter((name) => catalog.has(name));
  if (!names.length) return;
  const storedModels = await models.find(
    { provider_id: "OpenAI", name: { $in: names } },
    {
      select: {
        id: 1,
        name: 1,
        catalog_metadata: 1,
        ...openAIModelMetadataFields,
      },
    },
  );
  const updates: Parameters<typeof models.updateBatch>[0] = [];
  for (const stored of storedModels) {
    const metadata = catalog.get(stored.name)!;
    const previous: Record<string, unknown> =
      isObject(stored.catalog_metadata) ? stored.catalog_metadata : {};
    const latest = { ...previous, ...metadata };
    if (isDeepStrictEqual(previous, latest)) continue;

    /* Refresh catalog values and fill legacy defaults while preserving local edits. */
    const fields = getKeys(metadata).filter((field) =>
      field in previous ?
        isDeepStrictEqual(stored[field], previous[field])
      : !stored[field],
    );
    updates.push([
      {
        id: stored.id,
        catalog_metadata: stored.catalog_metadata,
        ...pickKeys(stored, fields),
      },
      { catalog_metadata: latest, ...pickKeys(metadata, fields) },
    ]);
  }
  if (updates.length) await models.updateBatch(updates);
};
