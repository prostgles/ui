import { workflowEnvNames } from "../runtimeSdk/workflowEnvNames";
import type { DBS } from "@src/index";
import { getToolTypescriptSchemas } from "./getToolTypescriptSchemas";
import { END_OF_SCHEMA_PLACEHOLDER } from "../runtimeSdk/defineAgenticWorkflow";
import { readdirSync, readFileSync } from "fs";
import { isDefined } from "prostgles-types";
import { join } from "path";
import { connectionManager } from "@src/index";
import { statePrgl } from "@src/init/startProstgles";
import { WORKFLOW_SDK_FILE_NAME } from "../runtimeSdk/workflowConstants";

const defineAgenticWorkflowDirectory = join(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "src",
  "McpHub",
  "ProstglesMcpHub",
  "ProstglesMCPServers",
  "Prostgles",
  "agenticWorkflow",
  "runtimeSdk",
);

export const allFilesInDirectory = new Map(
  readdirSync(defineAgenticWorkflowDirectory)
    .map((fileName) =>
      fileName.endsWith(".spec.ts") ? undefined : (
        ([
          fileName,
          readFileSync(join(defineAgenticWorkflowDirectory, fileName), "utf8"),
        ] as const)
      ),
    )
    .filter(isDefined),
);

const defineAgenticWorkflowTs = allFilesInDirectory.get(WORKFLOW_SDK_FILE_NAME);
export const defineAgenticWorkflowHandlersTs = allFilesInDirectory.get(
  "defineAgenticWorkflowHandlers.ts",
);

const defineAgenticWorkflowTsWithoutHandlers = defineAgenticWorkflowTs?.split(
  END_OF_SCHEMA_PLACEHOLDER,
)[0];

if (
  !defineAgenticWorkflowTs ||
  !defineAgenticWorkflowTsWithoutHandlers ||
  !defineAgenticWorkflowHandlersTs
) {
  throw new Error("Failed to read defineAgenticWorkflow.ts");
}

export const getDefineAgenticWorkflowTsWithDbAndMcpTypes = async ({
  dbs,
  purpose,
  userId,
  dbGeneratedSchema,
}: {
  dbs: DBS;
  purpose: "runtime" | "agent-prompt";
  userId: string | undefined;
  dbGeneratedSchema: string | undefined;
}) => {
  const defineAgenticWorkflowTsContent =
    purpose === "agent-prompt" ?
      defineAgenticWorkflowTsWithoutHandlers
    : defineAgenticWorkflowTs;
  const mcpServerToolDefinitions =
    purpose === "agent-prompt" ? undefined : (
      await getToolTypescriptSchemas(dbs, "*", "workflow", "compact", userId)
    );

  const startOfReplace = defineAgenticWorkflowTsContent.indexOf(
    "type McpServerToolDefinitions = ",
  );
  const endOfReplace = defineAgenticWorkflowTsContent.lastIndexOf(
    "//EndOfReplaceMcpServerToolDefinitions;",
  );
  if (
    startOfReplace === -1 ||
    endOfReplace === -1 ||
    endOfReplace < startOfReplace
  ) {
    throw new Error(
      "Could not find placeholder for McpServerToolDefinitions in defineAgenticWorkflow.ts",
    );
  }

  if (!mcpServerToolDefinitions) {
    return (
      defineAgenticWorkflowTsContent.slice(
        0,
        defineAgenticWorkflowTsContent.indexOf(
          "// type McpServerToolDefinitions =",
        ),
      ) + defineAgenticWorkflowTsContent.slice(endOfReplace)
    );
  }

  const McpTypes = [
    "type McpServerToolDefinitions = {",
    ...Object.entries(mcpServerToolDefinitions).map(([serverName, tool]) => {
      return [
        `  ${JSON.stringify(serverName)}: {`,
        ...Object.entries(tool).map(
          ([_toolName, { tsDefinition }]) => ` ${tsDefinition}`,
        ),
        "}",
      ].join("\n");
    }),
    "}",
  ].join("\n");

  const result =
    defineAgenticWorkflowTsContent.slice(0, startOfReplace) +
    McpTypes +
    defineAgenticWorkflowTsContent.slice(endOfReplace);

  const startOfDbSchemaReplace = result.lastIndexOf(
    "export type DBGeneratedSchema =",
  );
  const endOfDbSchemaReplace = result.lastIndexOf("//EndOfDBGeneratedSchema;");
  if (
    startOfDbSchemaReplace === -1 ||
    endOfDbSchemaReplace === -1 ||
    endOfDbSchemaReplace < startOfDbSchemaReplace
  ) {
    throw new Error(
      "Could not find placeholder for DBGeneratedSchema in defineAgenticWorkflow.ts",
    );
  }
  const DEFAULT_DB_GENERATED_SCHEMA = `
  export type DBGeneratedSchema = Record<string, { columns: Record<string, any> }>;
`;
  const dbSchema = dbGeneratedSchema || DEFAULT_DB_GENERATED_SCHEMA;
  return (
    result.slice(0, startOfDbSchemaReplace) +
    dbSchema +
    result.slice(endOfDbSchemaReplace)
  );
};

export type TableSchemaOpts =
  | {
      type: "full";
      ddlStatements: string | undefined;
    }
  | { type: "generic" };

export const getAgenticWorkflowFiles = async ({
  dbs,
  userId,
  connection_id,
  tableSchemaOpts,
}: {
  dbs: DBS;
  userId: string | undefined;
  connection_id: string;
  tableSchemaOpts: TableSchemaOpts;
}) => {
  const stateDb = connectionManager.connections?.find(
    (c) => c.id === connection_id && c.is_state_db,
  );
  const prgl =
    stateDb ?
      statePrgl!
    : connectionManager.getActiveConnection(connection_id).prgl;
  let dbSchema = undefined as undefined | string;
  if (tableSchemaOpts.type === "full") {
    const futureSchema = await prgl.getTSSchema({
      excludeFunctions: true,
      ddlWithRollback: tableSchemaOpts.ddlStatements,
    });
    dbSchema = futureSchema.tsSchema;
  }
  const defineAgenticWorkflowTsWithSchemas =
    await getDefineAgenticWorkflowTsWithDbAndMcpTypes({
      dbs,
      purpose: "runtime",
      userId,
      dbGeneratedSchema: dbSchema,
    });
  return {
    ...Object.fromEntries(allFilesInDirectory),
    /* The standalone SDK cannot import from the server's shared source. */
    "workflowEnvNames.ts": `export const workflowEnvNames = ${JSON.stringify(workflowEnvNames, null, 2)} as const;\n`,
    [WORKFLOW_SDK_FILE_NAME]: defineAgenticWorkflowTsWithSchemas,
    "defineAgenticWorkflowHandlers.ts": defineAgenticWorkflowHandlersTs,
  };
};
