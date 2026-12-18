import {
  filePageColumns,
  getFilePagesTableName,
} from "@common/managedTableSchema";
import type { TableDefinition } from "prostgles-server";
import { asName } from "prostgles-types";

export const getFilePagesTable = (
  fileTable: string,
  versionsTable: string | undefined,
): TableDefinition => {
  const pagesTable = getFilePagesTableName(fileTable);
  return {
    columns: filePageColumns,
    constraints: {
      [`${pagesTable}_pkey`]:
        "PRIMARY KEY (file_id, file_version, page_number)",
      page_file: `FOREIGN KEY (file_id) REFERENCES ${asName(fileTable)}(id) ON DELETE CASCADE`,
      ...(versionsTable && {
        page_revision: `FOREIGN KEY (file_id, file_version) REFERENCES ${asName(versionsTable)}(file_id, version) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED`,
      }),
    },
    indexes: {
      [`${pagesTable}_search_idx`]: { using: "gin", columns: "search_vector" },
    },
    publishRestrictions: { insert: false, update: false, delete: false },
  };
};
