import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import { getTableCardColumns } from "../../SmartCard/getTableCardColumns";
import type { ProstglesTableColumn } from "../tableUtils/getTableCols";

export const getCardViewFields = (
  table: DBSchemaTableWJoins,
  columns: ProstglesTableColumn[],
) => {
  const {
    subHeaderColumns,
    avatarColumn: configuredAvatarColumn,
    headerColumn: configuredHeaderColumn,
  } = getTableCardColumns(table, columns);
  const { headerColumn, avatarColumn } = getTableCardColumns(
    table,
    table.columns,
  );
  const { bodyColumns, headerActionColumns } = getTableCardColumns(
    table,
    columns.filter((column) => column.show && !column.hidden),
  );

  return {
    headerColumn:
      configuredHeaderColumn ?
        {
          ...configuredHeaderColumn,
          label:
            headerColumn?.label ?? configuredHeaderColumn.defaultConfig?.label,
        }
      : headerColumn,
    avatarColumn,
    avatarConfig:
      configuredAvatarColumn ??
      (avatarColumn && { ...avatarColumn, format: avatarColumn.renderAs }),
    subHeaderColumns,
    bodyColumns,
    headerActionColumns,
  };
};

export type CardViewFields = ReturnType<typeof getCardViewFields>;
