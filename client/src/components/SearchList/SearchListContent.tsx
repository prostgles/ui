import { isObject } from "@common/publishUtils";
import { mdiCheckAll, mdiSelectOff } from "@mdi/js";
import React, { useEffect, useMemo } from "react";
import { Checkbox } from "../Checkbox";
import ErrorComponent from "../ErrorComponent";
import { generateUniqueID } from "../FileInput/FileInput";
import { Label } from "../Label";
import { SearchInput } from "./SearchInput";
import type { SearchListProps } from "./SearchList";
import { SearchListItems } from "./SearchListItems";
import { useSearchListItems } from "./hooks/useSearchListItems";
import { useSearchListOnClick } from "./hooks/useSearchListOnClick";
import {
  SEARCH_LIST_INPUT_CLASSNAME,
  useSearchListOnKeyUpDown,
} from "./hooks/useSearchListOnKeyUpDown";
import { useSearchListSearch } from "./hooks/useSearchListSearch";
import { ClickCatchOverlayZIndex } from "@components/ClickCatchOverlay";

export const SearchListContent = <M extends boolean = false>(
  props: SearchListProps<M>,
) => {
  const {
    rootStyle = {},
    label,
    searchStyle = {},
    variant,
    onMultiToggle,
    items = [],
    inputID,
    className,
    onSearchItems,
    searchEmpty = false,
    placeholder,
    inputProps,
    inputEl,
    noSearchLimit = 5,
    style = {},
    autoFocus,
    onChange,
    onPressEnter,
    dataSignature,
    leftContent,
    rightContent,
    noBorder,
    belowSearchBoxContent,
  } = props;
  const multiSelect = !!onMultiToggle;
  const noShadow = variant?.includes("no-shadow");
  const rootRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const inputWrapperRef = React.useRef<HTMLDivElement>(null);
  const refList = React.useRef<HTMLUListElement>(null);
  const idRef = React.useRef(props.id ?? inputID ?? generateUniqueID());
  const id = idRef.current;
  const showHover = Boolean(onChange || onMultiToggle || onPressEnter);
  const {
    matchCase,
    setMatchCase,
    onSetTerm,
    searchTerm,
    searchAll,
    endSearch,
    searchClosed,
    searchItems = [],
    error,
    searchingItems,
    onStartSearch,
    searching,
    setSearchClosed,
    isSearch,
  } = useSearchListSearch(props);

  const { renderedItems, allSelected, renderedSelected } = useSearchListItems({
    ...props,
    searchItems,
    searchTerm,
    matchCase,
  });
  const selectableItems = renderedItems.filter((item) => !item.disabledInfo);
  const allVisibleItemsSelected =
    Boolean(selectableItems.length) &&
    selectableItems.every((item) => item.checked);

  const noList = isSearch ? searchClosed : false;

  const wrapperStyleFinal = useMemo(() => {
    if (noBorder) {
      return {
        borderRadius: 0,
        borderTop: "unset",
        borderBottom: "unset",
      };
    }
    if (searchClosed) return {};
    return {
      ...{
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
      },
    };
  }, [noBorder, searchClosed]);

  useSearchListOnClick({
    isSearch,
    dataSignature,
    onStartSearch,
    refInput: inputRef,
    refList: refList,
    searching,
    searchClosed,
    setSearchClosed,
  });

  useEffect(() => {
    if (autoFocus) {
      setTimeout(() => {
        const focusTarget =
          inputRef.current ?? refList.current?.querySelector("li");
        focusTarget?.focus();
      }, 5);
    }
  }, [autoFocus]);

  const { onKeyDown, showFirstItemAsFocused } = useSearchListOnKeyUpDown({
    refList,
    onPressEnter,
    matchCase,
    endSearch,
    searchTerm,
    searchAll,
    refInput: inputRef,
  });

  const noSearch =
    !multiSelect && // required to toggle all
    !onSearchItems &&
    items.length < noSearchLimit &&
    !searchTerm &&
    /** Ensure leftContent is shown even if search is not necessary */
    !leftContent;

  if (props.noSearchLimit && leftContent) {
    console.warn(
      "SearchList: noSearchLimit is ignored when leftContent is provided",
    );
  }

  const hasSearch = !noSearch && !inputEl;

  const listNode =
    error ? <ErrorComponent error={error} />
    : noList ? null
    : <SearchListItems
        {...props}
        ref={refList}
        renderedItems={renderedItems}
        tabbableIndex={
          noSearch ?
            renderedItems.findIndex(
              (item) => item.onPress && !item.disabledInfo,
            )
          : -1
        }
        isSearch={isSearch}
        searchTerm={searchTerm}
        inputWrapperRef={inputWrapperRef}
        searchingItems={searchingItems}
        onSearchAll={
          props.canSearchAll && searchTerm && !searchAll ?
            () => {
              inputRef.current?.focus();
              onStartSearch(searchTerm, matchCase, true);
            }
          : undefined
        }
        endSearch={endSearch}
        showHover={showHover}
        listStyle={props.listStyle}
        showFirstItemAsFocused={showFirstItemAsFocused}
      />;

  return (
    <div
      data-command="SearchList"
      className={
        "SearchList list-comp ta-left flex-col min-h-0 gap-dp5 font-16 font-normal " +
        className
      }
      ref={rootRef}
      onKeyDown={onKeyDown}
      style={{ ...style, ...(!isSearch ? rootStyle : {}) }}
    >
      {!!label && (
        <Label
          className="mb-p25"
          variant="normal"
          htmlFor={hasSearch ? id : undefined}
        >
          {label}
        </Label>
      )}
      <div
        className={
          "SearchListInput f-0 min-h-0 min-w-0 flex-row gap-p5 jc-start relative " +
          (!hasSearch && multiSelect ? " bg-color-2 " : "") +
          (isSearch ? " " : "  ai-center  ") +
          (!hasSearch && !multiSelect ? " hidden" : "")
        }
        style={{
          zIndex:
            isSearch && listNode ? ClickCatchOverlayZIndex + 1 : undefined,
          ...searchStyle,
        }}
      >
        {!hasSearch ?
          multiSelect ?
            <div className="pl-1 py-p5 noselect text-1p5 ws-nowrap">
              {allSelected.length || 0} selected
            </div>
          : null
        : <SearchInput
            id={id}
            leftContent={
              Boolean(leftContent || multiSelect) && (
                <>
                  {leftContent}
                  {!!multiSelect && (
                    <Checkbox
                      title={
                        allVisibleItemsSelected ? "Deselect all" : "Select all"
                      }
                      variant={props.checkboxVariant}
                      iconPath={
                        !props.checkboxVariant ? undefined
                        : allVisibleItemsSelected ?
                          mdiSelectOff
                        : mdiCheckAll
                      }
                      className={"mx-p5"}
                      disabledInfo={
                        selectableItems.length ? undefined : (
                          "No items to toggle"
                        )
                      }
                      data-command="SearchList.toggleAll"
                      checked={allVisibleItemsSelected}
                      indeterminate={
                        !props.checkboxVariant &&
                        Boolean(renderedSelected.length) &&
                        !allVisibleItemsSelected
                      }
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;

                        const newItems = items.map((d) => {
                          /** If filteted then only update the visible items */
                          const filteredItem =
                            !searchTerm ? d : (
                              renderedItems.find((_d) => _d.key === d.key)
                            );
                          return {
                            ...d,
                            checked:
                              filteredItem ?
                                d.disabledInfo ?
                                  d.checked
                                : checked
                              : d.checked,
                          };
                        });

                        onMultiToggle(newItems, e);
                      }}
                    />
                  )}
                </>
              )
            }
            withShadow={isSearch && !noShadow}
            inputRef={inputRef}
            inputWrapperRef={inputWrapperRef}
            onClickWrapper={(e) => {
              if (!listNode && searchEmpty) {
                onSetTerm(searchTerm || "", e);
              }
            }}
            wrapperStyle={wrapperStyleFinal}
            style={props.inputStyle}
            className={SEARCH_LIST_INPUT_CLASSNAME}
            data-command="SearchList.Input"
            {...inputProps}
            placeholder={placeholder}
            title={"Search"}
            value={searchTerm}
            onChange={(e) => {
              const searchTerm = e.currentTarget.value;
              onSetTerm(searchTerm, e);
            }}
            mode={
              isSearch ?
                {
                  "!listNode": !listNode,
                  "!noList": !noList,
                }
              : undefined
            }
            matchCaseState={
              props.matchCase?.hide ?
                undefined
              : {
                  value: !!matchCase,
                  onChange: (matchCase) => {
                    if (props.matchCase?.onChange) {
                      props.matchCase.onChange(matchCase);
                    } else {
                      setMatchCase(matchCase);
                    }
                  },
                }
            }
            isLoading={isSearch && searchingItems}
          />
        }
        {rightContent}
      </div>
      {belowSearchBoxContent}
      {listNode}
    </div>
  );
};

export const getValueAsText = (v: unknown): string | null | undefined =>
  v && (isObject(v) || Array.isArray(v)) ? JSON.stringify(v) : v?.toString();
