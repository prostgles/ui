import { getFilePagesTableName } from "@common/managedTableSchema";
import { LLM_PROMPT_VARIABLES, wrapCode } from "@common/llmUtils";
import { getProstglesMCPFullToolName } from "@common/mcpUtils";
import { recordReferenceTools } from "@common/recordLinks";
import { prostglesApiTypes } from "@common/prostglesApiTypes";
import { getElectronConfig } from "@src/electronConfig";
import { connectionManager } from "@src/index";
import { statePrgl } from "@src/init/startProstgles";

export const getFullPrompt = async ({
  prompt,
  schema,
  connectionId,
}: {
  prompt: string;
  schema: string;
  connectionId: string;
}) => {
  const connInfo = await connectionManager.getConnectionData(connectionId);
  const activeConnection =
    connectionManager.getActiveConnectionSilentFail(connectionId);
  const fileTableConfig = activeConnection?.dbConf.file_table_config;
  const fileTableName = fileTableConfig?.fileTable;
  const fileStorageInfo =
    !activeConnection ?
      "File storage status is unavailable because the connection is not active. Do not assume it is enabled."
    : !fileTableName ?
      "File storage is disabled for this connection. Enable it in Connection configuration > File storage before uploading files. Creating a table named files does not enable managed storage."
    : [
        `File storage is enabled for this connection: managed file table ${JSON.stringify(fileTableName)}, storage type ${fileTableConfig.storageType.type}. File bytes live in configured server-side local storage or S3, outside PostgreSQL and outside the workflow container; the table stores metadata.`,
        `Upload files using the normal database tools ${getProstglesMCPFullToolName("db", "insert")} or ${getProstglesMCPFullToolName("db", "insertMany")}. No separate upload tool or endpoint is needed. Storage enablement does not grant access: request the required tool and table permissions if missing. Raw SQL writes bypass managed file storage.`,
        `Each upload requires original_name (including extension) and data. For JSON/MCP requests use data: { encoding: "base64", data: "<standard base64 file bytes>" }; do not use a bare base64 string, file path, URL, or data URL. A byte array or { type: "Buffer", data: [0, 1, 2] } is also accepted. Node.js Buffer values serialize to the latter form.`,
        `Example ${getProstglesMCPFullToolName("db", "insert")} arguments: ${JSON.stringify(
          {
            tableName: fileTableName,
            data: {
              original_name: "hello.txt",
              data: { encoding: "base64", data: "SGVsbG8=" },
            },
            returning: { id: 1, url: 1 },
          },
        )}. For insertMany, data is an array of these file objects.`,
        `original_last_modified is optional (timestamp string). Custom metadata columns may also be written when permitted. Do not supply generated storage fields such as content_type, content_length, extension, url, or storage_key; Prostgles derives them.`,
        `Replace file bytes through ${getProstglesMCPFullToolName("db", "update")} with a filter, original_name and data in the same upload format. Delete through ${getProstglesMCPFullToolName("db", "delete")}.`,
        `In workflows use tableHandlers[${JSON.stringify(fileTableName)}].insert(file, { returning: { id: 1, url: 1 } }) or .insertMany(files, ...), with the file table included in databaseAccessDefinitions.tablePermissions. Read mounted input files with node:fs and pass their bytes; mounting a file alone does not upload it.`,
        `Read file bytes through the returned url (resolve relative URLs against the Prostgles application URL and use authorized access). The database data column is a placeholder, not the stored bytes. DOCKER_MCP_ENDPOINT is a tool proxy, not the file-serving base URL.`,
        `Text extraction is ${fileTableConfig.extractText ? "enabled" : "disabled"}. When extraction succeeds, query ${JSON.stringify(getFilePagesTableName(fileTableName))} by file_id, file_version (1 for unversioned files), and one-based page_number. Use page_text for annotation anchors. text_format distinguishes plain text from Markdown. The original Docling JSON is stored in docling_metadata.`,
      ].join("\n");
  const schemaWithInfo =
    !schema ?
      "No database schema was supplied. This does not establish that the database is empty."
    : [
        "Below (in the next sql code block) is the schema of database they're currently working with expressed as create statements so you have a better idea of relationships and constraints.",
        "\n\nIMPORTANT: Wrapped in an sql code block below is the schema of EXISTING TABLES AND VIEWS from the database. Tables can be accessed through the database tools. The schema is expressed as create statements to give you a better idea of relationships and constraints.",
        wrapCode("sql", schema),
        `\n`,
        `When interacting with the tables through non raw SQL tools, it is important that you include double quotes for table names that need escaping. `,
        `For example: db.find(${JSON.stringify("my users")}); db.insert("tools");`,
      ].join("\n");
  const promptWithContext = prompt
    .replaceAll(
      LLM_PROMPT_VARIABLES.PROSTGLES_SOFTWARE_NAME,
      getElectronConfig()?.isElectron ? "Prostgles Desktop" : "Prostgles UI",
    )
    .replace(
      LLM_PROMPT_VARIABLES.TODAY,
      new Date().toISOString().split("T")[0]!,
    )
    .replace(
      LLM_PROMPT_VARIABLES.SCHEMA,
      [schemaWithInfo, fileStorageInfo].join("\n\n"),
    )
    .replace(
      LLM_PROMPT_VARIABLES.DB_TYPESCRIPT_SCHEMA,
      wrapCode(
        "typescript",
        await (async () => {
          if (connInfo.is_state_db)
            return (await statePrgl?.getTSSchema())?.tsSchema ?? "";
          const prglConn = connectionManager.prglConnections.get(connectionId);
          if (!prglConn || prglConn.state !== "started") return "";
          return (await prglConn.prgl.getTSSchema()).tsSchema;
        })(),
      ),
    )
    .replace(
      LLM_PROMPT_VARIABLES.DB_HANDLER_SCHEMA,
      wrapCode("typescript", prostglesApiTypes),
    );
  // .replace(
  //   LLM_PROMPT_VARIABLES.DASHBOARD_TYPES,
  //   wrapCode("typescript", dashboardTypesContent),
  // );
  return [
    promptWithContext,
    `When your answer mentions database records or a count, link the relevant words to the successful ${recordReferenceTools.join(" or ")} call that supplied them. Copy the exact call ID from the tool result metadata (tool_call_id, tool_use_id or call_id) and prefix it with # in an inline Markdown link.`,
    "If a lookup with call ID call_abc123 returns Acme (row ID 42), write [Acme](#call_abc123). The link opens the whole saved result. Link multiple rows as a group, or filter the lookup to one row for a single-record preview. If a count with call ID call_def456 returns 3, write [3 matching customers](#call_def456).",
    "Reuse the href when citing that result later in this chat. To link a finding from SQL or another agent's chat, first obtain the supporting rows or count in this chat. If you lack a successful call and its exact ID, use plain text.",
  ].join("\n\n");
};
