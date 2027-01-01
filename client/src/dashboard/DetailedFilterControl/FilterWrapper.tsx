import type {
  DetailedFilterBase,
  DetailedJoinedFilter,
  FilterType,
} from "@common/filterUtils";
import {
  CORE_FILTER_TYPES,
  DATE_FILTER_TYPES,
  FTS_FILTER_TYPES,
  GEO_FILTER_TYPES,
  NUMERIC_FILTER_TYPES,
  TEXT_FILTER_TYPES,
} from "@common/filterUtils";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow, FlexRowWrap } from "@components/Flex";
import { Select } from "@components/Select/Select";
import { mdiCheckBold, mdiDelete } from "@mdi/js";
import { includes } from "prostgles-types";
import React from "react";
import type { Prgl } from "src/App";
import { CONTEXT_FILTER_OPERANDS } from "../AccessControl/ContextFilter";
import RTComp from "../RTComp";
import { JoinFilterTypeToggle } from "../SmartFilter/JoinFilterTypeToggle";
import { MinimisedFilter } from "../SmartFilter/MinimisedFilter";
import {
  DEFAULT_VALIDATED_COLUMN_INFO,
  type FilterColumn,
} from "../SmartFilter/smartFilterUtils";
import { colIs } from "../SmartForm/SmartFormField/fieldUtils";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import {
  AgeFilterTypes,
  getDefaultAgeFilter,
} from "./DetailedFilterBaseTypes/AgeFilter";
import {
  GeoFilterTypes,
  getDefaultGeoFilter,
} from "./DetailedFilterBaseTypes/GeoFilter";
import "./FilterWrapper.css";

export type FilterWrapperProps = {
  db: Prgl["db"];
  tableName: string;
  onChange: (filter?: DetailedFilterBase) => void;
  filter?: DetailedFilterBase;
  column: FilterColumn;
  selectedColumns: ColumnConfig[] | undefined;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
  hideToggle?: boolean;
  withShadow?: boolean;
  variant?: "row";
  error?: unknown;
  children?: React.ReactNode;
  headerContent?: React.ReactNode;
  headerActions?: React.ReactNode;
  rootFilter:
    | {
        value: DetailedJoinedFilter;
        onChange: (value: DetailedJoinedFilter | undefined) => void;
      }
    | undefined;
};

type FilterWrapperState = {
  popupAnchor?: HTMLElement;
  defaultSearch?: string;
  options?: string[];
  searchTerm?: string;
  allOptionsCount?: number;
  error?: unknown;
};
export class FilterWrapper extends RTComp<
  FilterWrapperProps,
  FilterWrapperState
> {
  state: FilterWrapperState = {
    searchTerm: "",
  };

  validatedFilterStr?: string;

  render() {
    const {
      onChange,
      filter,
      column,
      children,
      headerContent,
      headerActions,
      className = "",
      style = {},
      label = column.label || column.name,
      hideToggle = false,
      rootFilter,
    } = this.props;
    const error = this.state.error ?? this.props.error;
    let variant: typeof this.props.variant = this.props.variant ?? "row";
    if (
      filter?.type === "$in" ||
      filter?.type === "$nin" ||
      filter?.type === "$between" ||
      includes(AgeFilterTypes, filter?.type) ||
      window.isLowWidthScreen
    ) {
      variant = undefined;
    }

    const minimised = !!filter?.minimised;

    const fieldName = filter?.fieldName ?? column.name;

    const toggle = () => {
      onChange({
        ...filter,
        fieldName,
        minimised: !minimised,
      });
    };

    const rowVariant = variant === "row";

    const isSearchAll =
      column.type === "column" &&
      fieldName === "*" &&
      column.ordinal_position ===
        DEFAULT_VALIDATED_COLUMN_INFO.ordinal_position;
    const allowedTypes: {
      key: FilterType;
      label: string;
      subLabel?: string;
    }[] =
      isSearchAll ?
        CORE_FILTER_TYPES.filter((t) => t.key === "$term_highlight")
      : [
          ...CORE_FILTER_TYPES,
          ...(colIs(column, "_PG_date") ?
            [...DATE_FILTER_TYPES, ...NUMERIC_FILTER_TYPES]
          : []),
          ...(colIs(column, "_PG_postgis") ? GEO_FILTER_TYPES : []),
          ...(colIs(column, "_PG_numbers") ? NUMERIC_FILTER_TYPES : []),
          ...(colIs(column, "_PG_strings") ?
            [...TEXT_FILTER_TYPES, ...FTS_FILTER_TYPES]
          : []),
        ].filter(
          (v, i, arr) => !arr.some((_v, _i) => v.key === _v.key && i !== _i),
        );

    const btnColor = filter?.disabled ? undefined : "action";
    const disabledToggle = !hideToggle && filter && (
      <Btn
        type="button"
        title={(filter.disabled ? "Enable" : "Disable") + " filter"}
        iconPath={mdiCheckBold}
        size={minimised ? "micro" : "small"}
        className="DisableEnableToggle rounded-l"
        onClick={() => onChange({ ...filter, disabled: !filter.disabled })}
        color={btnColor}
      />
    );

    const toggleTitle = "Click to expand/collapse";
    if (minimised) {
      let filterTypeLabel =
        allowedTypes.find((t) => t.key === filter.type)?.label ?? filter.type;
      if (filter.complexFilter?.type === "controlled") {
        filterTypeLabel += ` ${filter.complexFilter.comparator}`;
      }
      return (
        <MinimisedFilter
          {...this.props}
          label={label}
          disabledToggle={disabledToggle}
          toggle={toggle}
          toggleTitle={toggleTitle}
          filterTypeLabel={filterTypeLabel}
        />
      );
    }

    const FilterTypeSelector = (
      <Select
        className="FilterWrapper_Type"
        data-command="FilterWrapper.typeSelect"
        title="Choose filter type"
        iconPath=""
        fullOptions={allowedTypes.map((ft) => ({ ...ft }))}
        value={filter?.type || ""}
        btnProps={{
          style: { borderRadius: 0 },
          color: "default",
          variant: "default",
        }}
        size="small"
        onChange={(type) => {
          let newF: DetailedFilterBase = {
            ...filter,
            type: type,
            fieldName,
          };

          if (includes(AgeFilterTypes, type)) {
            newF = getDefaultAgeFilter(fieldName, type);
          }

          if (includes(GeoFilterTypes, type)) {
            newF = getDefaultGeoFilter(fieldName);
          } else if (
            colIs(column, "_PG_date") ||
            (Array.isArray(filter?.value) &&
              type !== "$between" &&
              type !== "$in" &&
              type !== "$nin") ||
            ((type === "$between" || type === "$in" || type === "$nin") &&
              !Array.isArray(filter?.value))
          ) {
            delete newF.value;
            newF.disabled = type !== "$in" && type !== "$nin";
          } else if (
            typeof newF.value !== "string" &&
            TEXT_FILTER_TYPES.some((t) => t.key === type)
          ) {
            newF.value = (newF.value ?? "") + "";
            newF.disabled = true;
          }

          if (
            newF.contextValue &&
            !includes(CONTEXT_FILTER_OPERANDS, newF.type)
          ) {
            delete newF.contextValue;
            newF.value ??= "";
          }

          if (type === "not null" || type === "null") {
            newF.disabled = false;
          }

          onChange(newF);
        }}
      />
    );

    const filterNeedsValue = !filter?.type?.endsWith("null");
    const filterValueContent =
      filterNeedsValue ?
        <div
          className="FilterWrapper_Children flex-col min-h-0 min-w-0 gap-p5"
          style={{
            width:
              (
                rowVariant ||
                filter?.type === "$between" ||
                filter?.complexFilter?.type === "controlled"
              ) ?
                "max-content"
              : "100%",
            maxWidth: "100%",
          }}
        >
          {children}
        </div>
      : null;

    const filterContentNode =
      rowVariant && children && filterNeedsValue ? filterValueContent : null;
    const isWithoutControls = !filterContentNode;

    return (
      <FlexCol
        className={`FilterWrapper variant-${variant ?? ""} filter-bg relative gap-0 b b-action rounded o-hidden w-fit ${this.props.withShadow ? "shadow" : ""} ${error ? "b-danger" : ""} ${className}`}
        data-command="FilterWrapper"
        data-key={filter?.fieldName}
        data-filter-disabled={filter?.disabled || undefined}
        style={{
          maxWidth:
            rowVariant || filter?.type === "$between" ?
              "100%"
            : "min(400px, 100%)",
          maxHeight: "50vh",
          borderColor: error ? "var(--danger)" : undefined,
          ...style,
        }}
      >
        <FlexRow
          className={`gap-0 ${
            isWithoutControls ? " "
            : rowVariant ? " ai-stretch"
            : " ai-start mt-p5 "
          }`}
        >
          <FlexRowWrap
            style={rowVariant ? { flex: "none" } : {}}
            className="FilterWrapper__TypeLabelContainer gap-0 f-1 font-medium noselect pointer noselect  ai-center"
          >
            <FlexRow className="FilterWrapper__LabelContainer gap-0">
              {disabledToggle}
              {rootFilter && (
                <JoinFilterTypeToggle
                  value={rootFilter.value.type}
                  disabled={Boolean(
                    filter?.disabled || rootFilter.value.disabled,
                  )}
                  onChange={(type) => {
                    rootFilter.onChange({
                      ...rootFilter.value,
                      type,
                    });
                  }}
                />
              )}
              <Btn
                className={`FilterWrapper_Field flex-row `}
                data-command="FilterWrapper_Field"
                onClick={toggle}
                variant="default"
                size="small"
                title={toggleTitle}
                color={btnColor}
              >
                {label}
              </Btn>
            </FlexRow>
            {FilterTypeSelector}
            {headerContent}
          </FlexRowWrap>

          {filterContentNode}

          {headerActions}
          <Btn
            iconPath={mdiDelete}
            data-command="FilterWrapper.deleteFilter"
            title="Delete filter"
            size="small"
            onClick={() => {
              onChange();
            }}
          />
        </FlexRow>

        {rowVariant ? null : filterValueContent}
        <ErrorComponent
          className="FilterWrapper_Error bt b-danger p-p5"
          error={error}
          findMsg={true}
        />
      </FlexCol>
    );
  }
}
