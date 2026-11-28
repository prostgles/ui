import { isDeepStrictEqual } from "node:util";
import { isObject, omitKeys } from "prostgles-types";
import type { DBS } from "..";
import type { SchemaConfigLlmCredential } from "../schemaConfig";

export const syncConfiguredLlmCredential = async (
  db: Pick<DBS, "llm_credentials" | "llm_providers">,
  { provider_id: provider, ...credential }: SchemaConfigLlmCredential,
  userId: string,
) => {
  let providerId: string;
  let providerSettingsChanged = false;
  if (typeof provider === "string") {
    providerId = provider;
  } else if (isObject(provider) && "id" in provider) {
    const requestSettings = {
      id: 1,
      api_url: 1,
      extra_body: 1,
      extra_headers: 1,
    } as const;
    const previous = await db.llm_providers.findOne(
      { id: String(provider.id) },
      { select: requestSettings, forUpdate: true },
    );
    const current = await db.llm_providers.insert(provider, {
      onConflict: "DoUpdate",
      returning: requestSettings,
    });
    providerId = current.id;
    providerSettingsChanged = !isDeepStrictEqual(previous, current);
  } else {
    throw new Error(
      "Expected a provider ID or a provider definition with an ID",
    );
  }

  const name = String(credential.name ?? providerId);
  const row = {
    ...credential,
    name,
    provider_id: providerId,
    user_id: userId,
    api_key: credential.api_key ?? "",
    extra_body: credential.extra_body ?? null,
    extra_headers: credential.extra_headers ?? null,
    is_default: credential.is_default ?? false,
  };
  const existing = await db.llm_credentials.findOne(
    { name },
    { forUpdate: true },
  );
  if (
    existing &&
    !providerSettingsChanged &&
    isDeepStrictEqual(omitKeys(existing, ["id", "created"]), row)
  )
    return;

  if (!existing && credential.name == null) {
    /* Older config syncs stored omitted names as NULL. Preserve an unambiguous row and its references. */
    const [legacy, other] = await db.llm_credentials.find(
      {
        name: null,
        provider_id: providerId,
        user_id: userId,
        api_key: String(row.api_key),
      },
      { select: { id: 1 }, limit: 2, forUpdate: true },
    );
    if (legacy && !other) {
      await db.llm_credentials.update({ id: legacy.id }, row);
      return;
    }
  }
  await db.llm_credentials.insert(row, {
    onConflict: { action: "DoUpdate", conflictColumns: ["name"] },
  });
};
