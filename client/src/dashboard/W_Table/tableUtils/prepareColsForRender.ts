import type { WindowSyncItem } from "../../Dashboard/dashboardUtils";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import type { ProstglesTableColumn } from "./getTableCols";
import { isNumericTableColumn } from "./isNumericTableColumn";
import { updateWCols } from "./tableUtils";

export const prepareColsForRender = (
  cols: ProstglesTableColumn[],
  getWCols: () => ColumnConfigWithInfo[],
  w: WindowSyncItem<"table">,
) => {
  const wcols = getWCols();
  return cols
    .filter((c) => {
      if (Array.isArray(wcols)) {
        const match = wcols.find((_c) => _c.name === c.name);
        if (match) {
          return Boolean(match.show);
        }
      }
      return !c.hidden;
    })
    .toSorted((a, b) => {
      if (Array.isArray(wcols)) {
        const _a = wcols.findIndex((c) => c.name === a.name),
          _b = wcols.findIndex((c) => c.name === b.name);
        if (_a > -1 && _b > -1) {
          return _a - _b;
        }
      }
      return 0;
    })
    .map((c) => ({
      ...c,
      /* Align numbers to right for an easier read */
      headerClassname:
        c.style?.type === "Barchart" ? ""
        : isNumericTableColumn(c) ? " jc-end  "
        : " ",
      onResize: (width: number) => {
        void updateWCols(
          w,
          getWCols().map((column) =>
            column.name === c.key ? { ...column, width } : column,
          ),
        );
      },
    }));
};
