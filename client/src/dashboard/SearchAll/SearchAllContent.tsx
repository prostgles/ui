import { FlexCol } from "@components/Flex";
import Loading from "@components/Loader/Loading";
import { SearchList } from "@components/SearchList/SearchList";
import React, { useState } from "react";
import type { SearchAllProps } from "./SearchAll";
import type { SearchAllState } from "./hooks/useSearchAllState";
import { useSearchAllListProps } from "./hooks/useSearchListProps";
import { useSearchTables } from "./hooks/useSearchTables";
import {
  SearchAllResultPopup,
  type SearchAllResult,
} from "./SearchAllResultPopup";

export const SearchAllContent = (props: SearchAllProps & SearchAllState) => {
  const {
    defaultTerm,
    tablesToSearch,
    loading,
    matchCase,
    setMatchCase,
    currentSearchedTable,
  } = props;
  const searchRowState = useSearchTables(props);
  const [selectedResult, setSelectedResult] = useState<SearchAllResult>();
  const searchListProps = useSearchAllListProps({
    ...props,
    ...searchRowState,
    onOpenResult: setSelectedResult,
  });

  return (
    <div className="flex-row f-1 w-full min-h-0">
      <FlexCol className="min-w-0 min-h-0 f-1">
        <SearchList
          key={props.mode}
          autoFocus={true}
          leftContent={props.leftContent}
          onType={props.onType}
          inputProps={{
            "data-command": "SearchAll",
          }}
          matchCase={{
            value: matchCase,
            onChange: setMatchCase,
          }}
          belowSearchBoxContent={
            !loading ? null : (
              <div
                style={{ display: "none" }}
                className={
                  "flex-row w-fit f-0 min-h-0 ai-center h-fit text-1 mx-p5 my-p25 skeleton font-12 gap-p5"
                }
              >
                <Loading sizePx={12} className="f-0" show={loading} />
                <div className="f-1 ta-left ">{`Searching ${currentSearchedTable} (${tablesToSearch.indexOf(currentSearchedTable!) + 1}/${tablesToSearch.length})`}</div>
              </div>
            )
          }
          id="search-all-db"
          className={"f-1 min-w-0 flex-col "}
          defaultSearch={defaultTerm}
          limit={1000}
          noSearchLimit={0}
          {...searchListProps}
        />
      </FlexCol>
      {selectedResult && (
        <SearchAllResultPopup
          result={selectedResult}
          prgl={props}
          onClose={() => setSelectedResult(undefined)}
        />
      )}
    </div>
  );
};
