import { FlexRowWrap } from "@components/Flex";
import { Select } from "@components/Select/Select";
import { mdiFilter } from "@mdi/js";
import React from "react";
import type { SearchAllState } from "./hooks/useSearchAllState";

export const SearchAllFooter = ({
  setTablesToSearch,
  tablesToSearch,
  setTypesToSearch,
  typesToSearch,
  tablesAndViews,
  mode,
}: SearchAllState) => {
  const resultTypes = ["tables", "queries", "actions", "workflows"] as const;
  const isDataSearch = mode === "rows";
  const selectedCount =
    isDataSearch ? tablesToSearch.length : typesToSearch.length;
  const totalCount = isDataSearch ? tablesAndViews.length : resultTypes.length;
  const selectionName = isDataSearch ? "table" : "type";
  const filterProps = {
    limit: 1000,
    size: "small",
    multiSelect: true,
    btnProps: {
      iconPath: mdiFilter,
      children:
        selectedCount && selectedCount === totalCount ?
          `All ${selectionName}s`
        : `${selectedCount} ${selectionName}${selectedCount === 1 ? "" : "s"}`,
    },
  } as const;
  return (
    <FlexRowWrap className="font-16 font-normal">
      {mode !== "rows" ?
        <Select
          {...filterProps}
          title="Filter result types"
          options={resultTypes}
          value={typesToSearch}
          onChange={setTypesToSearch}
        />
      : <Select
          {...filterProps}
          title="Filter tables"
          fullOptions={tablesAndViews.map((t) => ({
            key: t.name,
            label: [t.schema !== "public" ? t.schema : undefined, t.label]
              .filter(Boolean)
              .join("."),
            subLabel: t.subLabel,
          }))}
          value={tablesToSearch}
          onChange={setTablesToSearch}
        />
      }
    </FlexRowWrap>
  );
};
