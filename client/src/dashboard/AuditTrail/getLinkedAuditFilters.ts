import {
  reverseParsedPath,
  type AuditTableRow,
  type FullFilter,
  type ParsedJoinPath,
} from "prostgles-types";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { getJoinPathError } from "../W_Table/tableUtils/getJoinPaths";

export const getLinkedAuditFilters = (
  table: DBSchemaTableWJoins,
  tables: DBSchemaTableWJoins[],
  rowFilter: Record<string, unknown>,
) => {
  const { audit } = table;
  if (!audit || "error" in audit || !audit.linked) {
    return;
  }

  const filters: FullFilter<AuditTableRow, void>[] = [];
  const { paths, rowJoinName } = audit.linked;
  for (const steps of paths) {
    let currentTable = table;
    const path: ParsedJoinPath[] = [];
    for (const step of steps) {
      const name = typeof step === "string" ? step : step.table;
      const target = tables.find((t) => t.name === name);
      const select = target?.publishInfo.select;
      if (!target || !select || select.disabledMethods?.find) {
        break;
      }
      if (typeof step === "string") {
        const [join, other] = currentTable.joinOptions.filter(
          (j) => j.table === name,
        );
        if (!join || other) {
          return {
            error: `Specify a unique join from ${currentTable.name} to ${name} in auditPaths`,
          };
        }
        path.push({ table: name, on: join.on });
      } else {
        path.push(step);
      }
      currentTable = target;
    }
    if (
      path.length !== steps.length ||
      (currentTable.audit && "error" in currentTable.audit)
    ) {
      continue;
    }
    if (!path.length || !currentTable.audit) {
      return { error: "Each audit path must lead to an audited table" };
    }
    const error = getJoinPathError(tables, table.name, path);
    if (error) {
      return { error };
    }

    /* Join the event to its current row, then follow the reverse path back
       to the selected row. EXISTS keeps overlapping paths from duplicating events. */
    filters.push({
      $and: [
        {
          schema_name: currentTable.qualifiedNameParts.schema,
          table_name: currentTable.qualifiedNameParts.name,
        },
        {
          $existsJoined: {
            path: [{ table: currentTable.name, on: rowJoinName }],
            filter: {
              $existsJoined: {
                path: reverseParsedPath(path, table.name),
                filter: rowFilter,
              },
            },
          },
        },
      ],
    });
  }
  return filters.length ? { filters } : undefined;
};
