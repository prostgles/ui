import type { DBSSchemaForInsert } from "@common/publishUtils";
import { llmModelKey } from "@common/llmUtils";
import { isDeepStrictEqual } from "node:util";
import { getKeys, includes, omitKeys, pickKeys } from "prostgles-types";
import type { DBS } from "..";
import { llmProviderNames } from "../serverFunctions/askLLM/setupLLMProviders";
import type { LLMCred, SchemaConfig } from "../schemaConfig";

type CredentialDb = Pick<
  DBS,
  "llm_credentials" | "llm_providers" | "llm_models"
>;

export const syncConfiguredLlmCredentials = async (
  db: CredentialDb,
  credentials: NonNullable<SchemaConfig["llmCredentials"]>,
  userId: string,
) => {
  const names = new Set<string>();
  const customProviders = new Map<
    string,
    ReturnType<typeof getProviderDefinition>
  >();
  const rows = credentials.map((credential) => {
    const providerId =
      credential.provider === "Custom" ?
        credential.providerName
      : credential.provider;
    const name = credential.name ?? providerId;
    if (names.has(name)) {
      throw new Error(`Duplicate LLM credential name "${name}"`);
    }
    names.add(name);

    if (credential.provider === "Custom") {
      if (includes(llmProviderNames, providerId)) {
        throw new Error(`Custom LLM provider name "${providerId}" is reserved`);
      }
      const definition = getProviderDefinition(credential);
      const previous = customProviders.get(providerId);
      const conflictingField =
        previous &&
        getKeys(definition).find(
          (key) =>
            key in previous &&
            !isDeepStrictEqual(previous[key], definition[key]),
        );
      if (conflictingField) {
        throw new Error(
          `Conflicting ${conflictingField} for LLM provider "${providerId}"`,
        );
      }
      customProviders.set(providerId, { ...previous, ...definition });
    }

    const row = {
      name,
      provider_id: providerId,
      user_id: userId,
      api_key: credential.apiKey,
      extra_body: credential.extraBody ?? null,
      extra_headers: credential.extraHeaders ?? null,
      is_default: credential.isDefault ?? false,
    } satisfies DBSSchemaForInsert["llm_credentials"];
    return { row, useProviderName: credential.name == null };
  });

  const changedProviders = new Set<string>();
  for (const provider of customProviders.values()) {
    if (await syncCustomProvider(db, provider))
      changedProviders.add(provider.providerName);
  }

  /* Clear the old default before assigning a new one in the same batch. */
  rows.sort((a, b) => Number(a.row.is_default) - Number(b.row.is_default));
  for (const { row, useProviderName } of rows) {
    const existing = await db.llm_credentials.findOne(
      { name: row.name },
      { forUpdate: true },
    );
    if (
      existing &&
      !changedProviders.has(row.provider_id) &&
      isDeepStrictEqual(omitKeys(existing, ["id", "created"]), row)
    )
      continue;

    if (!existing && useProviderName) {
      /* Older configs stored omitted names as NULL. Keep an unambiguous row and its references. */
      const [legacy, other] = await db.llm_credentials.find(
        {
          name: null,
          provider_id: row.provider_id,
          user_id: userId,
          api_key: row.api_key,
        },
        { select: { id: 1 }, limit: 2, forUpdate: true },
      );
      if (legacy && !other) {
        await db.llm_credentials.update({ id: legacy.id }, row);
        continue;
      }
    }
    await db.llm_credentials.insert(row, {
      onConflict: { action: "DoUpdate", conflictColumns: ["name"] },
    });
  }
};

const syncCustomProvider = async (
  db: CredentialDb,
  {
    providerName,
    endpoint,
    providerOptions,
    models,
  }: ReturnType<typeof getProviderDefinition>,
) => {
  const requestSettings = {
    id: 1,
    api_url: 1,
    extra_body: 1,
    extra_headers: 1,
  } as const;
  const previous = await db.llm_providers.findOne(
    { id: providerName },
    { select: requestSettings, forUpdate: true },
  );
  const current = await db.llm_providers.insert(
    { ...providerOptions, id: providerName, api_url: endpoint },
    { onConflict: "DoUpdate", returning: requestSettings },
  );
  for (const { name, ...metadata } of models ?? []) {
    await db.llm_models.insert(
      { name, provider_id: providerName, ...metadata },
      {
        onConflict:
          Object.values(metadata).some((value) => value !== undefined) ?
            { action: "DoUpdate", conflictColumns: llmModelKey }
          : "DoNothing",
      },
    );
  }
  return !isDeepStrictEqual(previous, current);
};

const getProviderDefinition = (
  credential: Extract<LLMCred, { provider: "Custom" }>,
) =>
  pickKeys(credential, [
    "providerName",
    "endpoint",
    "providerOptions",
    "models",
  ]);
