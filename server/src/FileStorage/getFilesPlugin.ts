import {
  annotationsTableColumns,
  fileTableExtractionColumns,
  getFilePagesTableName,
} from "@common/managedTableSchema";
import { getFileServePath } from "@common/utils";
import type { SUser } from "@src/authConfig/sessionUtils";
import type { ParseTableConfigArgs } from "@src/Plugins/parsePlugins";
import type { PluginDefinition } from "@src/Plugins/Plugins";
import type { ProstglesContext, SchemaConfigDatabase } from "@src/schemaConfig";
import type { TableConfig, TableHooks } from "prostgles-server";
import {
  createJobControlFunctionDefiner,
  getLocalStorageClient,
} from "prostgles-server";
import type { FileTableConfig } from "prostgles-server/dist/ProstglesTypes";
import type { StorageClient } from "prostgles-server/dist/StorageClient/StorageClientTypes";
import { getFileVersionTableName } from "prostgles-server/dist/StorageClient/fileVersionUtils";
import { asName, omitKeys } from "prostgles-types";
import { getCloudClient } from "../cloudClients/cloudClients";
import { getAnnotationsTableHook } from "../FileStorage/getAnnotationsTableHook";
import { getFilesTableTextExtractionHook } from "../FileStorage/getFilesTableHook";
import { getFilesTableJobs } from "../FileStorage/getFilesTableJobs";
import { getFilePagesTable } from "./getFilePagesTable";
import { getFileTableOptions } from "./getFileTableOptions";

type FileTableConfigWithReferencedTables = NonNullable<
  SchemaConfigDatabase["file_table_config"]
> &
  Pick<FileTableConfig, "referencedTables">;

export const getFilesPlugin = async ({
  con,
  conMgr,
  app,
  dbs,
  databaseConfig,
  jobsTableName,
}: ParseTableConfigArgs & { jobsTableName: string }): Promise<
  PluginDefinition | undefined
> => {
  const connectionId = con.id;
  const fileTableConfig: FileTableConfigWithReferencedTables | null =
    databaseConfig.file_table_config;

  if (!fileTableConfig?.fileTable) return;

  const storageClient: StorageClient | undefined = await (async () => {
    if (fileTableConfig.storageType.type === "local") {
      return getLocalStorageClient({
        /* Use path.resolve when using a relative path. Otherwise will get 403 forbidden */
        localFolderPath: conMgr.getFileFolderPath(con),
      });
    } else if (fileTableConfig.storageType.credential_id) {
      const s3Credentials = await dbs.credentials.findOne({
        id: fileTableConfig.storageType.credential_id,
      });
      if (s3Credentials) {
        return getCloudClient({
          accessKeyId: s3Credentials.key_id,
          secretAccessKey: s3Credentials.key_secret,
          Bucket: s3Credentials.bucket!,
          region: s3Credentials.region || "auto",
          endpoint: s3Credentials.endpoint_url,
        });
      }
    } else {
      console.error(
        "Could not find cloud credentials for fileTable config. File storage will not be set up ",
      );
    }
  })();

  if (!storageClient) return;

  const fileTable: FileTableConfig = {
    expressApp: app,
    tableName: fileTableConfig.fileTable,
    fileServePath: getFileServePath({ connectionId, fileId: undefined }),
    storageClient,
    referencedTables: fileTableConfig.referencedTables,
    versioning: fileTableConfig.versioning,
  };

  const { extractText, extractTextOptions, annotationsTable } = fileTableConfig;

  const versionsTable =
    fileTable.versioning ? getFileVersionTableName(fileTable) : undefined;
  const pagesTable = getFilePagesTableName(fileTable.tableName);
  fileTable.derivedTables = [
    {
      tableName: pagesTable,
      joinPath:
        versionsTable ?
          [
            {
              table: versionsTable,
              on: [{ file_id: "file_id", file_version: "version" }],
            },
          ]
        : [{ table: fileTable.tableName, on: [{ file_id: "id" }] }],
    },
  ];
  if ([annotationsTable, versionsTable, jobsTableName].includes(pagesTable)) {
    throw new Error(
      `File pages table name "${pagesTable}" conflicts with another managed table`,
    );
  }
  const tableConfig: TableConfig = {
    [fileTable.tableName]: {
      ...fileTableExtractionColumns,
      columns:
        extractText ?
          fileTableExtractionColumns.columns
        : omitKeys(fileTableExtractionColumns.columns, [
            "text_extraction_job_id",
          ]),
      constraints:
        extractText ?
          {
            text_extraction_job: `FOREIGN KEY (text_extraction_job_id) REFERENCES ${asName(jobsTableName)}(id)`,
          }
        : undefined,
    },
    [pagesTable]: getFilePagesTable(fileTable.tableName, versionsTable),
  };

  if (annotationsTable) {
    tableConfig[annotationsTable] = {
      columns: annotationsTableColumns,
      constraints: {
        annotation_selection_pages: `CHECK (
          jsonb_array_length(text_selections) > 0
          AND page IS NOT DISTINCT FROM (text_selections->0->>'page')::integer
          AND end_page IS NOT DISTINCT FROM (text_selections->-1->>'page')::integer
        )`,
        references_file_table:
          "FOREIGN KEY (file_id) REFERENCES " +
          asName(fileTableConfig.fileTable) +
          "(id) ON DELETE CASCADE",
        ...(versionsTable && {
          references_file_version: `FOREIGN KEY (file_id, file_version) REFERENCES ${asName(versionsTable)}(file_id, version)`,
        }),
      },
    };
  }

  const tableHooks: TableHooks<void, ProstglesContext> | undefined = {
    ...getFilesTableTextExtractionHook(fileTable.tableName, !!extractText),
    ...(annotationsTable ?
      (getAnnotationsTableHook(
        annotationsTable,
        fileTable.tableName,
        versionsTable,
      ) as TableHooks<void, ProstglesContext>)
    : undefined),
  };

  const jobDefinitions =
    extractText ?
      { extractFileText: getFilesTableJobs(fileTable, extractTextOptions) }
    : undefined;
  const defineJobControl =
    jobDefinitions &&
    createJobControlFunctionDefiner<void, ProstglesContext, SUser>()(
      jobDefinitions,
    );

  return {
    fileTable,
    tableConfig,
    tableOptions: getFileTableOptions(fileTable, annotationsTable),
    tableHooks,
    jobDefinitions,
    functions:
      defineJobControl ?
        {
          __prostgles_fileExtraction: {
            userFilter: { type: "admin" },
            functions: {
              extractFileText: defineJobControl({
                jobName: "extractFileText",
                operation: "startOrRetry",
              }),
              cancelFileTextExtraction: defineJobControl({
                jobName: "extractFileText",
                operation: "cancel",
              }),
              rerunFileTextExtraction: defineJobControl({
                jobName: "extractFileText",
                operation: "rerun",
              }),
            },
          },
        }
      : undefined,
  };
};
