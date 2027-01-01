import { mdiSetCenter, mdiSetNone } from "@mdi/js";
import { includes } from "prostgles-types";
import React, { type ReactNode } from "react";
import {
  DATE_FILTER_TYPES,
  getFinalFilterInfo,
  TEXT_FILTER_TYPES,
} from "@common/filterUtils";
import { sliceText } from "@common/utils";
import { Icon } from "@components/Icon/Icon";
import type { FilterWrapperProps } from "../DetailedFilterControl/FilterWrapper";
import "./MinimisedFilter.css";

export const FullFilterValuesContext = React.createContext(false);

type P = FilterWrapperProps & {
  disabledToggle: ReactNode;
  toggle: VoidFunction;
  toggleTitle: string;
  filterTypeLabel: string | undefined;
};

export const MinimisedFilter = ({
  filter,
  label,
  column,
  style,
  toggle,
  toggleTitle,
  disabledToggle,
  className,
  filterTypeLabel,
  rootFilter,
}: P) => {
  const showFullValues = React.useContext(FullFilterValuesContext);
  if (!filter) return null;

  const maxLen = 26;
  const getValueForDisplay = <AsText extends boolean>(
    filterValue: unknown,
    asFullText: AsText,
  ): AsText extends true ? string : React.ReactNode => {
    if (filter.contextValue) {
      return `{{${filter.contextValue.objectName}.${filter.contextValue.objectPropertyName}}}`;
    }
    if (Array.isArray(filterValue)) {
      if (filter.type === "$between") {
        if (asFullText) {
          return [
            getValueForDisplay(filterValue[0], asFullText),
            "and",
            getValueForDisplay(filterValue[1], asFullText),
          ].join(" ");
        }
        return (
          <>
            {getValueForDisplay(filterValue[0], asFullText)}
            <span className="ws-pre text-1p5 font-normal font-14"> and </span>
            {getValueForDisplay(filterValue[1], asFullText)}
          </>
        ) as AsText extends true ? string : ReactNode;
      } else {
        if (asFullText) {
          return (
            "(\n" +
            filterValue.map((v) => JSON.stringify(v)).join(", \n") +
            "\n)"
          );
        }
        const willEllipse = filterValue.join().length > maxLen;
        if (willEllipse && filterValue.length < 5) {
          return `( ${filterValue.map((v) => JSON.stringify(sliceText(v, 10))).join(", ")} ) `;
        }

        return (
          <>
            ({" "}
            {sliceText(JSON.stringify(filterValue).slice(1, -1), maxLen, "...")}{" "}
            )
            {filterValue.length > 2 && (
              <span className="text-1p5 ml-p5" style={{ fontWeight: 600 }}>
                {" "}
                ({filterValue.length})
              </span>
            )}
          </>
        ) as AsText extends true ? string : ReactNode;
      }
    }

    if (!filterValue && includes(["$in", "$nin"], filter.type)) {
      return `( )`;
    }

    const isStringDate =
      ![...TEXT_FILTER_TYPES, ...DATE_FILTER_TYPES].some(
        ({ key }) => filter.type === key,
      ) &&
      column.udt_name === "date" &&
      typeof filterValue === "string" &&
      filterValue;
    if (
      (filterValue &&
        filterValue instanceof Date &&
        (filterValue as any).toLocaleDateString) ||
      isStringDate
    ) {
      const date = new Date(filterValue);
      if (
        column.udt_name === "date" ||
        date.toISOString().endsWith("00:00:00.000Z")
      ) {
        return date.toISOString().split("T")[0] ?? "";
      }
      return date.toLocaleDateString();
    }
    if (filter.type === "$ST_DWithin") {
      return getFinalFilterInfo(filter);
    }

    return JSON.stringify(filterValue ?? "");
  };
  const { disabled, value } = filter;

  const filterValueText = getValueForDisplay(filter.value, true);
  const Content = showFullValues ? "div" : "button";

  return (
    <div
      className={
        "FilterWrapper_MinimisedRoot flex-row ai-center noselect relative b w-fit max-w-full min-w-0 " +
        className
      }
      data-filter-disabled={disabled || value === undefined || undefined}
      style={{ ...style, borderRadius: "1em" }}
    >
      {disabledToggle}
      <Content
        type={showFullValues ? undefined : "button"}
        className="FilterWrapper_MinimisedContent flex-row ai-center min-w-0 b-0"
        style={{
          fontSize: "inherit",
          padding: window.isMobileDevice ? "2px 6px" : "4px 8px",
          paddingInlineStart: disabledToggle ? 0 : undefined,
        }}
        title={showFullValues ? undefined : toggleTitle}
        onClick={showFullValues ? undefined : toggle}
      >
        {rootFilter && (
          <Icon
            title={
              rootFilter.value.type === "$existsJoined" ?
                "exists"
              : "not exists"
            }
            path={
              rootFilter.value.type === "$existsJoined" ?
                mdiSetCenter
              : mdiSetNone
            }
            sizeName="small"
            className="text-1 mr-p25 f-0"
          />
        )}
        <span
          data-command="FilterWrapper_FieldName"
          className="FilterWrapper_FieldName font-16 font-medium mr-p25"
        >
          {label}
        </span>
        <span className="FilterWrapper_Type mr-p25 font-14">
          {filterTypeLabel}
        </span>
        {filter.type !== "not null" && filter.type !== "null" && (
          <span
            className="min-w-0 min-h-0 text-ellipsis font-16 font-normal"
            title={filterValueText}
            style={{
              maxWidth: showFullValues ? undefined : "300px",
              whiteSpace: showFullValues ? "pre-wrap" : "nowrap",
              overflowWrap: showFullValues ? "anywhere" : undefined,
              color:
                disabled ? "var(--text-2)"
                : column.tsDataType === "string" ? "var(--color-text)"
                : column.udt_name === "date" ? "#0000ad"
                : column.tsDataType === "number" ? "var(--color-number)"
                : "black",
            }}
          >
            {showFullValues ?
              filterValueText
            : getValueForDisplay(value, false)}
          </span>
        )}
      </Content>
    </div>
  );
};
