import type { CardMode } from "@common/ColumnConfig/cardLayout";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { getTableCardColumns } from "./getTableCardColumns";
import type { ParsedFieldConfig } from "./SmartCard";

export const getCardLayoutFieldConfigs = (
  table: DBSchemaTableWJoins,
  columns: ColumnConfigWithInfo[],
  cardMode: CardMode,
): (ParsedFieldConfig & { columnConfig: ColumnConfigWithInfo })[] => {
  const {
    avatarColumn,
    headerColumn,
    headerColumns,
    headerActionColumns,
    bodyColumns,
  } = getTableCardColumns(table, columns, cardMode);
  return [
    ...headerColumns.map((column) => ({
      name: column.name,
      columnConfig: column,
      label: "",
      cardHeader: {
        column,
        isAvatar: column === avatarColumn,
        isTitle: column === headerColumn,
      },
    })),
    ...headerActionColumns.map((column) => ({
      name: column.name,
      columnConfig: column,
      label: "",
      cardHeaderActionOnly: true,
    })),
    ...bodyColumns.map(({ column, hideLabel, style, cardSection }) => ({
      name: column.name,
      columnConfig: column,
      renderMode:
        column.defaultRenderAs?.fullWidth ? ("full" as const) : undefined,
      label: hideLabel ? "" : column.label,
      style,
      cardSection,
    })),
  ];
};
