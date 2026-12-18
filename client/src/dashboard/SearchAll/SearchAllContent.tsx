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
  const { defaultTerm, matchCase, setMatchCase, mode } = props;
  const searchRowState = useSearchTables(props);
  const { searchProgress, searchTerm } = searchRowState;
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
          noResultsContent={
            mode === "rows" && (searchProgress || !searchTerm) ?
              null
            : undefined
          }
          belowSearchBoxContent={
            searchProgress && (
              <Loading
                show
                sizePx={12}
                className="w-fit f-0 text-1 mx-p5 my-p25 skeleton font-12 gap-p5"
                message={searchProgress}
              />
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
