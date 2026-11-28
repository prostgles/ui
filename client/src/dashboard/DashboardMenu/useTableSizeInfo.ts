import type { DBSSchema } from "@common/publishUtils";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { usePromise } from "prostgles-client";
import { useMemo } from "react";
import { bytesToSize } from "../BackupAndRestore/BackupsControls";
import type { DBSchemaTablesWJoins } from "../Dashboard/dashboardUtils";
import { kFormatter } from "../W_Table/tableUtils/kFormatter";

export type TablesWithInfo = (DBSchemaTablesWJoins[number] & {
  endText: string;
  endTitle: string;
  count: number;
  sizeNum: number;
})[];

/**
 * TODO: move up to Dashboard level and provide via context to avoid fetching every time
 */
export const useTableSizeInfo = (
  workspaceOptions: DBSSchema["workspaces"]["options"],
) => {
  const { tables, db } = usePrgl();
  const { tableListEndInfo, tableListSortBy } = workspaceOptions;
  const tablesWithInfoNonSorted = usePromise(async () => {
    return await Promise.all(
      tables.map(async (t) => {
        const tableEndInfo =
          t.isView && tableListEndInfo === "size" ? "none" : tableListEndInfo;
        let count = 0;
        let sizeNum = 0;
        const countRequestedAndAllowed =
          tableEndInfo === "count" && db[t.name]?.count;
        const tableHasColumnsAndWillNotError = !!t.columns.length;
        const shouldGetCount =
          countRequestedAndAllowed && tableHasColumnsAndWillNotError;

        try {
          count = Number(
            (shouldGetCount ? await db[t.name]?.count?.() : 0) ?? 0,
          );
          sizeNum = Number(
            tableEndInfo === "size" ? await db[t.name]?.size?.() : 0,
          );
        } catch (e) {}
        if (!Number.isFinite(sizeNum)) sizeNum = 0;
        if (!Number.isFinite(count)) count = 0;

        const endTitle =
          tableEndInfo === "none" ? ""
          : tableEndInfo === "size" ? "Table size"
          : "Row count";
        const endText =
          tableEndInfo === "none" ? "" : (
            (tableEndInfo === "size" ?
              sizeNum === 0 ?
                "0 Bytes"
              : bytesToSize(sizeNum, 0)
            : +count > 0 ? kFormatter(+count)
            : "") || ""
          );

        return {
          ...t,
          endText,
          endTitle,
          count,
          sizeNum,
        };
      }),
    );
  }, [tables, tableListEndInfo, db]);

  const tablesWithInfo: TablesWithInfo = useMemo(() => {
    if (!tablesWithInfoNonSorted) {
      const tablesWithEmptyInfo = tables.map((t) => ({
        ...t,
        endText: "",
        endTitle: "",
        count: 0,
        sizeNum: 0,
      }));
      if (tableListSortBy === "name")
        return tablesWithEmptyInfo.sort((a, b) => a.name.localeCompare(b.name));
      return tablesWithEmptyInfo;
    }
    return tablesWithInfoNonSorted.sort((a, b) => {
      if (tableListSortBy === "name") return a.name.localeCompare(b.name);
      if (tableListSortBy === "extraInfo" && tableListEndInfo === "count")
        return +b.count - +a.count;
      if (tableListSortBy === "extraInfo" && tableListEndInfo === "size")
        return b.sizeNum - a.sizeNum;
      return 0;
    });
  }, [tableListSortBy, tableListEndInfo, tablesWithInfoNonSorted, tables]);

  return {
    tablesWithInfo,
    isLoading: !tablesWithInfoNonSorted,
  };
};
