import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SearchListItem,
  SearchListProps,
  SearchListSearchOptions,
} from "../SearchList";
import { getValueAsText } from "../SearchListContent";

export const useSearchListSearch = (
  props: Pick<
    SearchListProps,
    | "onSearchItems"
    | "searchEmpty"
    | "dataSignature"
    | "onSearch"
    | "onType"
    | "matchCase"
    | "defaultMatchCase"
    | "defaultValue"
    | "defaultSearch"
    | "variant"
  >,
) => {
  const [searchTerm, setSearchTerm] = useState("");
  const {
    onSearchItems,
    searchEmpty,
    dataSignature,
    onSearch,
    onType,
    variant,
    defaultValue,
    defaultSearch,
  } = props;
  const isSearch = variant?.startsWith("search");

  const searching = useRef<
    SearchListSearchOptions & {
      term: string;
      dataSignature?: string;
      cancelCurrentSearch: VoidFunction;
    }
  >();
  useEffect(() => () => searching.current?.cancelCurrentSearch(), []);

  const [searchState, setSearchState] = useState<{
    searchItems: SearchListItem[];
    searchingItems: boolean;
    searchClosed: boolean;
    searchAll: boolean;
    error?: unknown;
    dataSignature?: string;
    term?: string;
  }>({
    searchClosed: true,
    searchAll: false,
    searchingItems: false,
    searchItems: [],
  });
  const searchClosed = searchState.searchClosed;
  const updateSearchState = useCallback(
    (newState: Partial<typeof searchState>) => {
      setSearchState((prevState) => ({
        ...prevState,
        ...newState,
      }));
    },
    [setSearchState],
  );

  const [matchCaseValue, setMatchCaseValue] = useState(
    props.matchCase?.value ?? props.defaultMatchCase ?? false,
  );
  const matchCase = props.matchCase?.value ?? matchCaseValue;

  const setSearchClosed = useCallback(
    (closed: boolean) => updateSearchState({ searchClosed: closed }),
    [updateSearchState],
  );
  const endSearch = useCallback(
    (force = false) => {
      if (force || (isSearch && !searchClosed)) {
        searching.current?.cancelCurrentSearch();
        setSearchTerm(getValueAsText(defaultValue) ?? "");
        setSearchClosed(true);
      }
    },
    [defaultValue, isSearch, searchClosed, setSearchClosed],
  );

  const onStartSearch = useCallback(
    (term: string, searchMatchCase = matchCase, searchAll = false) => {
      if (!onSearchItems) return;

      if (searching.current) {
        if (
          searching.current.term === term &&
          searching.current.matchCase === searchMatchCase &&
          searching.current.searchAll === searchAll
        ) {
          return;
        }
        searching.current.cancelCurrentSearch();
      }

      if (typeof term !== "string" || (!searchEmpty && !term)) {
        updateSearchState({
          searchItems: [],
          searchingItems: false,
          searchAll,
        });

        void onSearchItems(term);
      } else {
        updateSearchState({ searchItems: [], searchingItems: true, searchAll });
        const controller = new AbortController();
        const options = {
          matchCase: searchMatchCase,
          searchAll,
          signal: controller.signal,
        };
        const timeout = setTimeout(async () => {
          try {
            await onSearchItems(term, options, (searchItems) => {
              if (controller.signal.aborted) return;
              updateSearchState({
                searchItems,
                searchClosed: false,
                error: undefined,
                dataSignature,
                term,
              });
            });
          } catch (error) {
            if (!controller.signal.aborted) {
              updateSearchState({ error, searchClosed: true });
            }
          } finally {
            if (!controller.signal.aborted) {
              searching.current = undefined;
              updateSearchState({ searchingItems: false });
            }
          }
        }, 400);
        searching.current = {
          ...options,
          dataSignature,
          term,
          cancelCurrentSearch: () => {
            clearTimeout(timeout);
            controller.abort();
            searching.current = undefined;
            updateSearchState({ searchingItems: false, error: undefined });
          },
        };
      }
    },
    [dataSignature, matchCase, onSearchItems, searchEmpty, updateSearchState],
  );

  const onSetTerm = useCallback(
    (
      searchTerm: string,
      e?:
        | React.ChangeEvent<HTMLInputElement>
        | React.MouseEvent<HTMLDivElement, MouseEvent>,
    ) => {
      onType?.(searchTerm, (newTerm) => {
        searchTerm = newTerm;
      });
      setSearchTerm(searchTerm);
      onSearch?.(searchTerm, e);
      onStartSearch(searchTerm);
    },
    [onStartSearch, onSearch, onType],
  );

  useEffect(() => {
    const defaultValueText = getValueAsText(defaultValue);
    if (typeof defaultValueText === "string" && defaultValueText) {
      setSearchTerm(defaultValueText);
    } else if (typeof defaultSearch === "string" && defaultSearch) {
      onSetTerm(defaultSearch, undefined);
    }
  }, [defaultSearch, defaultValue, onSetTerm, setSearchTerm]);

  const setMatchCase = useCallback(
    (value: boolean) => {
      setMatchCaseValue(value);
      updateSearchState({ searchClosed: false });
      if (searchTerm) {
        onStartSearch(searchTerm, value, searchState.searchAll);
      }
    },
    [onStartSearch, searchTerm, searchState.searchAll, updateSearchState],
  );

  return {
    matchCase,
    setMatchCase,
    onSetTerm,
    searching,
    onStartSearch,
    searchTerm,
    endSearch,
    setSearchClosed,
    isSearch,
    ...searchState,
  };
};
export type SearchListState = ReturnType<typeof useSearchListSearch>;
