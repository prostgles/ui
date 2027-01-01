import type { Primitive } from "d3";
import { type AnyObject } from "prostgles-types";
import React from "react";
import type { TestSelectors } from "../../Testing";
import type { Checkbox } from "../Checkbox";
import "../List.css";
import type { OptionKey } from "../Select/Select";
import type { SearchInputProps } from "./SearchInput";
import "./SearchList.css";
import { SearchListContent } from "./SearchListContent";

export type SvgIconName =
  keyof typeof import("@mdi/js") extends `mdi${infer FuncName}` ? FuncName
  : never;

export type SearchListItemContent =
  | {
      content: React.ReactNode;
      iconLeft?: undefined;
      contentLeft?: undefined;
      contentRight?: undefined;
      contentBottom?: undefined;
      contentTop?: undefined;
    }
  | {
      content?: undefined;
      iconLeft?:
        | ({
            type: "Icon";
            path: string;
            title?: string;
            style?: React.CSSProperties;
          } & TestSelectors)
        | ({
            type: "SvgIcon";
            pathName: SvgIconName;
            title?: string;
            style?: React.CSSProperties;
          } & TestSelectors);
      contentLeft?: React.ReactNode;
      contentRight?: React.ReactNode;
      contentBottom?: React.ReactNode;
      contentTop?:
        | React.ReactNode
        | ((renderedItems: ParsedListItem[], index: number) => React.ReactNode);
    };
export type SearchListItem = TestSelectors & {
  key: OptionKey;
  label?: string | React.ReactNode;
  /**
   * Parent labels are used to group items in the search list.
   */
  parentLabels?: string[];
  groupIcon?: React.ReactNode;
  rowStyle?: React.CSSProperties;
  rowClassname?: string;
  title?: string;
  subLabel?: string;
  ranking?: number | ((searchTerm: string) => number);
  checked?: boolean;
  selected?: boolean;
  onPress?: (
    e:
      | React.MouseEvent<HTMLLIElement, globalThis.MouseEvent>
      | React.KeyboardEvent<HTMLLIElement>,
    term?: string,
  ) => void;
  style?: React.CSSProperties;
  styles?: {
    rowInner?: React.CSSProperties;
    labelWrapper?: React.CSSProperties;
    label?: React.CSSProperties;
    subLabel?: React.CSSProperties;
    labelRootWrapperStyle?: React.CSSProperties;
  };
  data?: AnyObject | Primitive | null;
  disabledInfo?: string;
} & SearchListItemContent;

export type ParsedListItem = Omit<SearchListItem, "iconLeft"> & {
  node?: React.ReactNode;
  rank?: number;
};

export type OnPartialResult = (searchItems: SearchListItem[]) => void;

export type SearchListSearchOptions = {
  matchCase: boolean;
  searchAll: boolean;
  signal: AbortSignal;
};

export type SearchListProps<M extends boolean = false> = TestSelectors & {
  defaultSearch?: string;
  defaultValue?: string;

  onChange?: (val: M extends true ? OptionKey[] : OptionKey, e: any) => void;
  onSearch?: (term: string, e: any) => void;
  onSearchItems?: (
    term: string,
    opts?: SearchListSearchOptions,
    onPartialResult?: OnPartialResult,
  ) => Promise<void>;
  canSearchAll?: boolean;
  onType?: (term: string, setTerm: (newTerm: string) => void) => void;
  items?: SearchListItem[];
  onReorder?: (newItems: SearchListItem[]) => void;
  style?: React.CSSProperties;
  className?: string;
  /**
   * The id is used for the header checkbox to ensure it works
   */
  id?: string;

  inputID?: string;
  checkboxed?: boolean;
  checkboxVariant?: React.ComponentProps<typeof Checkbox>["variant"];
  placeholder?: string;
  autoFocus?: boolean;
  inputProps?: Pick<
    SearchInputProps,
    "type" | "leftContent" | "wrapperStyle" | keyof TestSelectors | "autoFocus"
  >;

  leftContent?: React.ReactNode;
  rightContent?: React.ReactNode;
  belowSearchBoxContent?: React.ReactNode;

  /**
   * If provided then allows toggling all values
   */
  onMultiToggle?: (
    items: SearchListItem[],
    e: React.ChangeEvent<HTMLInputElement>,
  ) => void;
  inputEl?: HTMLElement;
  dontHighlight?: boolean;
  label?: React.ReactNode;
  variant?: "search" | "search-no-shadow";
  noBorder?: boolean;
  selectedKey?: OptionKey;
  rootStyle?: React.CSSProperties;
  listStyle?: React.CSSProperties;
  /** Defaults to true. Disable when rows sit flush against borders or shadows. */
  roundedItems?: boolean;

  /**
   * Number of rows to slice from result
   */
  limit?: number;

  /**
   * If number of items is below this value then hide search bar
   */
  noSearchLimit?: number;

  /**
   * If specified then pressing Enter will trigger this instead of the first result UNLESS arrow keys have been moved
   */
  onPressEnter?: (term: string, searchAll: boolean, matchCase: boolean) => any;

  defaultMatchCase?: boolean;
  matchCase?:
    | {
        hide?: undefined;
        value?: boolean;
        onChange: (matchCase: boolean) => any;
      }
    | {
        hide: true;
        value?: undefined;
        onChange?: undefined;
      };

  searchStyle?: React.CSSProperties;
  searchEmpty?: boolean;

  /* Used to identify when to refresh the data */
  dataSignature?: string;

  inputStyle?: React.CSSProperties;

  noResultsContent?: React.ReactNode;
  endOfResultsContent?: React.ReactNode;

  rowStyleVariant?: "row-wrap";
  autoScrollToBottom?: boolean;
};

export const SearchList = <M extends boolean = false>(
  props: SearchListProps<M>,
) => {
  const hasMicroCheckboxes = props.checkboxVariant === "micro";
  return (
    <SearchListContent
      {...props}
      className={`${props.className ?? ""} ${hasMicroCheckboxes ? "SearchList_micro" : ""}`}
      items={
        !hasMicroCheckboxes ?
          props.items
        : props.items?.map((item) => ({
            ...item,
            styles: {
              ...item.styles,
              rowInner: {
                opacity: item.checked ? 1 : 0.75,
                ...item.styles?.rowInner,
              },
              label: {
                fontSize: "14px",
                fontWeight: item.checked ? 500 : 400,
                ...item.styles?.label,
              },
            },
          }))
      }
    />
  );
};
