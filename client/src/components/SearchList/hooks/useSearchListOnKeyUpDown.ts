import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { SearchListProps } from "../SearchList";

export const SEARCH_LIST_INPUT_CLASSNAME = "search-list-comp-input";

export type SearchListOnKeyUpDownProps = Pick<
  SearchListProps,
  "onPressEnter"
> & {
  refInput: React.RefObject<HTMLInputElement>;
  refList: RefObject<HTMLUListElement>;
  searchTerm: string | undefined;
  searchAll: boolean;
  matchCase: boolean;
  endSearch: (force?: boolean) => void;
};
export const useSearchListOnKeyUpDown = ({
  refList,
  refInput,
  onPressEnter,
  endSearch,
  searchTerm,
  searchAll,
  matchCase,
}: SearchListOnKeyUpDownProps) => {
  const getFocusInfo = useCallback(() => {
    const list = refList.current;
    const { activeElement } = document;
    const listIsFocused = Boolean(
      activeElement && list?.contains(activeElement),
    );

    const inputIsFocused = !!activeElement?.closest(
      "." + SEARCH_LIST_INPUT_CLASSNAME,
    );
    return { listIsFocused, inputIsFocused };
  }, [refList]);

  const focusedRowIndexRef = useRef<number | undefined>(0);
  const [showFirstItemAsFocused, setShowFirstItemAsFocused] = useState(false);
  useEffect(() => {
    focusedRowIndexRef.current = undefined;
  }, [getFocusInfo, searchTerm, refInput]);

  const onKeyDown: React.KeyboardEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      const list = refList.current;
      const input = refInput.current;
      const { activeElement } = document;
      if (!activeElement || !e.currentTarget.contains(document.activeElement)) {
        return;
      }
      const { listIsFocused, inputIsFocused } = getFocusInfo();
      /* Enter can commit the typed term before suggestions have loaded. */
      if (
        e.key === "Enter" &&
        inputIsFocused &&
        onPressEnter &&
        focusedRowIndexRef.current === undefined &&
        searchTerm
      ) {
        e.preventDefault();
        onPressEnter(searchTerm, searchAll, matchCase);
        endSearch(true);
        return;
      }
      if (!list) {
        return;
      }
      const listItems = [...list.children].filter(
        (el) => el instanceof HTMLLIElement,
      );
      const firstListItem = listItems.at(0);
      const lastListItem = listItems.at(-1);

      if (listIsFocused && e.key === "ArrowLeft") {
        input?.focus();
      }
      setShowFirstItemAsFocused(Boolean(inputIsFocused && searchTerm?.length));

      /* Prevent annoying select all when not within input */
      if (e.key === "a" && e.ctrlKey && !inputIsFocused) {
        input?.focus();
        input?.select();
        e.preventDefault();
        return;
      }

      if (e.key === "Enter" && inputIsFocused) {
        e.preventDefault();
        firstListItem?.click();
      }

      if (
        listIsFocused &&
        e.key.length === 1 &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        input?.focus();
        return;
      }

      if (e.key === "ArrowUp") {
        if (activeElement === firstListItem || !listIsFocused) {
          lastListItem?.focus();
        } else if (listItems.length && activeElement instanceof HTMLLIElement) {
          listItems[listItems.indexOf(activeElement) - 1]?.focus();
        }
        e.preventDefault();
      } else if (e.key === "ArrowDown") {
        if (activeElement === lastListItem || !listIsFocused) {
          firstListItem?.focus();
        } else if (listItems.length && activeElement instanceof HTMLLIElement) {
          listItems[listItems.indexOf(activeElement) + 1]?.focus();
        }
        e.preventDefault();
      }

      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        focusedRowIndexRef.current =
          activeElement instanceof HTMLLIElement ?
            listItems.indexOf(activeElement)
          : -1;
      }
    },
    [
      endSearch,
      onPressEnter,
      refInput,
      refList,
      searchTerm,
      searchAll,
      matchCase,
      getFocusInfo,
    ],
  );

  return { onKeyDown, showFirstItemAsFocused };
};
