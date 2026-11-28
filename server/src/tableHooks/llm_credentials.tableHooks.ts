import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { fetchModels } from "@src/serverFunctions/askLLM/fetchModels";
import type { TableHooks } from "prostgles-server";

export const llmCredentialsTableHooks = {
  llm_credentials: {
    afterEach: [
      {
        commands: { insert: 1, update: 1 },
        validate: async ({ row, dbx }) => {
          await fetchModels(dbx, row);
        },
      },
    ],
  },
} as const satisfies TableHooks<DBGeneratedSchema>;
