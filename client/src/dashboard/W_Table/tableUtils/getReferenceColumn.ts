import type {
  ColumnConfig,
  ColumnConfigNested,
  ColumnConfigWithInfo,
} from "@common/ColumnConfig/ColumnConfig";
import type { DBSchemaTableWithRenderInfo } from "../../Dashboard/getTables";
import { getReferenceJoinPath } from "./getReferenceJoinPath";
import { getMappedColumnAlias } from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";

/** Compose a table's reference display using an ordinary linked column. */
export const getReferenceColumn = (
  column: ColumnConfig & Pick<ColumnConfigWithInfo, "info">,
  tables: DBSchemaTableWithRenderInfo[],
  name: string,
): ColumnConfigNested | undefined => {
  if (column.nested || column.computedConfig || column.format) return;
  const component = column.info?.defaultRenderAs?.params.component;
  if (component && component !== "File" && component !== "FileAnnotation")
    return;
  const references = column.info?.references;
  const reference = references?.length === 1 ? references[0] : undefined;
  if (!reference) return;
  const table = tables.find((table) => table.name === reference.ftable);
  if (!table || (component && !table.referenceDisplay)) return;
  const buttonVariant = column.style?.buttonVariant;
  const display = getReferenceDisplay(table, buttonVariant);
  if (!display) {
    return;
  }
  return {
    name,
    label: column.label ?? column.info?.label ?? column.name,
    show: column.show,
    idx: column.idx,
    width: column.width,
    ...(buttonVariant && { style: { buttonVariant } }),
    display: display.drillDown,
    nested: {
      fallbackColumn: column.name,
      fallbackOnEmpty: !table.referenceDisplay || undefined,
      path: [getReferenceJoinPath(reference)],
      columns: display.columns,
      display: display.values,
      joinType: "left",
      limit: 1,
    },
  };
};

export const getReferenceDisplay = (
  table: DBSchemaTableWithRenderInfo,
  buttonVariant?: NonNullable<ColumnConfig["style"]>["buttonVariant"],
) => {
  const { referenceDisplay } = table;
  const options: typeof referenceDisplay =
    referenceDisplay ??
    (table.card?.headerColumn ?
      { columns: [{ name: table.card.headerColumn }] }
    : undefined);
  if (!options?.columns.length) return;
  /* An unavailable display field must not make the parent table query fail. */
  if (
    options.columns.some(
      (field) =>
        !table.columns.some(
          (column) => column.name === field.name && column.select,
        ) && !getMappedColumnAlias(field, table),
    )
  )
    return;

  const drillDown =
    options.display?.type !== "values" ?
      ("drillable-records" as const)
    : undefined;
  const columns = options.columns.map(({ name, format }) => {
    const targetColumn = table.columns.find((column) => column.name === name);
    return {
      name,
      show: true,
      format:
        format ?? targetColumn?.renderAs ?? table.columnConfigs?.[name]?.format,
      ...(buttonVariant && {
        style: { ...targetColumn?.style, buttonVariant },
      }),
      display: drillDown,
    };
  });
  return {
    columns,
    drillDown,
    values:
      options.display?.type === "values" ?
        options.display
      : ({ type: "values", labels: "none" } as const),
  };
};
