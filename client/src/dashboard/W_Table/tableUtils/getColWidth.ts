import type { ProstglesTableColumn } from "./getTableCols";
import { _PG_numbers, includes } from "prostgles-types";

const minColumnWidth = 60;
const minBarchartColumnWidth = 180;
const maxColumnWidth = 300;

export const getColWidth = <
  T extends Pick<
    ProstglesTableColumn,
    "name" | "tsDataType" | "udt_name" | "width" | "nested" | "style"
  >,
  K extends keyof T,
>(
  cols: T[],
  data: any[] = [],
  key: K,
  windowWidth?: number,
) => {
  /** If data AND no existing widths then calculate width based on row content length */
  const someColumnHasWidth = cols.some((c) => Number.isFinite(c.width));
  const tableWidth = windowWidth ?? maxColumnWidth;
  let assignedColumnWidth = 0;
  return cols.map((c, i) => {
    const chartMinWidth =
      hasCellBarchart(c) ? minBarchartColumnWidth : undefined;
    if (someColumnHasWidth) {
      return { ...c, width: c.width ?? chartMinWidth };
    }
    if (cols.length === 1 && !includes(_PG_numbers, c.udt_name)) {
      return { ...c, width: Math.max(tableWidth - 10, chartMinWidth ?? 0) };
    }
    const isLastColumn = i === cols.length - 1;
    let width = 20;

    const udtNameWidths: Partial<Record<typeof c.udt_name, number>> = {
      uuid: 160,
      geography: 160,
      geometry: 160,
      timestamp: 200,
      // bool: 100,
    };
    const tsWidths: Partial<Record<typeof c.tsDataType, number>> = {
      // number: 100,
    };

    const fixedWidth = udtNameWidths[c.udt_name] ?? tsWidths[c.tsDataType];
    if (fixedWidth) {
      width = fixedWidth;
    } else {
      let maxTextContentWidth = 0;
      data.map((r) => {
        const data = r[c[key]];
        const dataIsSingleNestedColumnSoMustExcludePropertyNames =
          c.nested?.columns.filter((nc) => nc.show).length === 1 &&
          c.nested.display?.type !== "timechart" &&
          Array.isArray(data);
        const dataAsString = JSON.stringify(
          dataIsSingleNestedColumnSoMustExcludePropertyNames ?
            Object.values(data[0] ?? {})
          : data || "",
        );
        const textContentWidth =
          (dataAsString.length -
            (dataIsSingleNestedColumnSoMustExcludePropertyNames ? 0 : 0)) *
          8;
        maxTextContentWidth = Math.max(maxTextContentWidth, textContentWidth);
      });
      const iconSizeAsTextLength = 4;
      const labelWidth = (String(c.name).length + iconSizeAsTextLength) * 8;
      const existingWidth =
        Number.isFinite(c.width) ? c.width! : maxTextContentWidth;
      if (c.name === "file_annotation_id") {
        // debugger;
        console.log(c.name, { labelWidth, maxTextContentWidth, existingWidth });
      }
      /** Must be within 100px and 300px */
      width = Math.min(
        Math.max(
          width,
          maxTextContentWidth,
          labelWidth,
          minColumnWidth,
          existingWidth,
        ),
        maxColumnWidth,
      );

      /**
       * TODO: should just workout top widest columns and split free space between them.
       *  If free space AND last column is lengthy then extend last column to fill it
       * */
      if (isLastColumn && !includes(_PG_numbers, c.udt_name)) {
        const remainingWidth = tableWidth - assignedColumnWidth;
        if (remainingWidth > 20) {
          width = remainingWidth;
        }
      }
    }
    width = Math.max(width, chartMinWidth ?? minColumnWidth);

    assignedColumnWidth += width;
    return {
      ...c,
      width,
    };
  });
};

const hasCellBarchart = (
  column: Pick<ProstglesTableColumn, "nested" | "style">,
): boolean =>
  column.nested ?
    (!column.nested.display || column.nested.display.type === "values") &&
    column.nested.columns.some((child) => child.show && hasCellBarchart(child))
  : column.style?.type === "Barchart";
