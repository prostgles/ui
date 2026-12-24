import type { CardMode } from "@common/ColumnConfig/cardLayout";
import type { DetailedFilterBase } from "@common/filterUtils";
import { classOverride, FlexRow, FlexRowWrap } from "@components/Flex";
import Loading from "@components/Loader/Loading";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";
import { SvgIcon } from "@components/SvgIcon";
import {
  type AnyObject,
  type TableInfo,
  type ValidatedColumnInfo,
} from "prostgles-types";
import React, { useState } from "react";
import type { Prgl } from "../../App";
import type { SmartCardListProps } from "../SmartCardList/SmartCardList";
import type { SmartFormProps } from "../SmartForm/SmartForm";
import { RenderValue } from "../SmartForm/SmartFormField/RenderValue";
import { SmartCardActions } from "./SmartCardActions";
import { SmartCardColumn } from "./SmartCardColumn";
import { useFieldConfigParser } from "./useFieldConfigParser";
import { getProperty } from "@common/utils";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { SmartCardHeader } from "./SmartCardHeader";
import { CARD_ITEM_CLASS } from "../W_Table/CardView/constants";
import {
  getCardFieldTitle,
  inlineCardLabelStyle,
  type CardFieldSection,
} from "./getSectionedCardColumns";
import { SmartCardSections } from "./SmartCardSections";
import "./RowCard.css";
import { CardBodyActions } from "./CardBodyActions";
import {
  CardActionColumnsContext,
  getCardActionColumns,
} from "../W_Table/ColumnMenu/ColumnDisplayFormat/ActionColumns";

type NestedSmartCardProps = Pick<SmartCardProps, "footer" | "excludeNulls">;
type NestedSmartFormProps = Pick<
  SmartFormProps,
  "hideNullBtn" | "enableInsert" | "insertBtnText" | "label" | "onSuccess"
>;

export type FieldConfigTable = FieldConfigBase & {
  fieldConfigs: FieldConfigNested[];
  tableInfo: TableInfo;
  tableColumns: ValidatedColumnInfo[];
  getRowFilter?: (row: AnyObject) => AnyObject;
  select?: string | AnyObject;
  render?: (rows: AnyObject[]) => React.ReactNode;
  smartFormProps?: NestedSmartFormProps;
  smartCardProps?: NestedSmartCardProps;
};

export type FieldConfigNested = FieldConfig<any> | FieldConfigTable;

export type ParsedNestedFieldConfig = ParsedFieldConfig | FieldConfigTable;

export type FieldConfigBase<T extends AnyObject | void = void> = {
  /* Is the column or table name */
  name: T extends AnyObject ? keyof T : string;
  style?: React.CSSProperties;
  className?: string;

  hide?: boolean;
  label?: string;
  columnConfig?: ColumnConfigWithInfo;
  cardSection?: CardFieldSection;
  cardHeaderActionOnly?: boolean;
  cardHeader?: {
    column: ColumnConfigWithInfo;
    isAvatar: boolean;
    isTitle: boolean;
  };
};

export type FieldConfigRender<
  T extends AnyObject = AnyObject,
  K extends keyof T | string = string,
> = (
  value: K extends keyof T ? T[K] : any,
  row: T,
  data: {
    rows: T[];
    index: number;
  },
) => React.ReactNode;

export type ParsedFieldConfig<
  T extends AnyObject = AnyObject,
  K extends keyof T | string = string,
> = FieldConfigBase<T> & {
  select?: "*" | number | AnyObject | keyof T;
  hideIf?: (value: K extends keyof T ? T[K] : any, row: T) => boolean;
  render?: FieldConfigRender<T, K>;
  /**
   * Defaults to "value"
   */
  renderMode?: "valueNode" | "value" | "full";
};

export type FieldConfig<
  T extends AnyObject = AnyObject,
  K extends keyof T | string = string,
> = string | ParsedFieldConfig<T, K>;

export type SmartCardCommonProps = {};

export type SmartCardProps<T extends AnyObject = AnyObject> = Pick<
  Prgl,
  "db" | "tables" | "methods" | "sql"
> &
  Pick<SmartCardListProps<T>, "tableName" | "tables"> & {
    flat?: boolean;
    defaultData: T;
    fullData: {
      rows: T[];
      index: number;
    };
    rowFilter?: DetailedFilterBase[];

    columns?: ValidatedColumnInfo[];

    className?: string;
    style?: React.CSSProperties;
    contentClassname?: string;
    contentStyle?: React.CSSProperties;
    variant?: "row" | "col" | "row-wrap";
    cardMode?: CardMode;

    confirmUpdates?: boolean;
    showLocalChanges?: boolean;

    onChange?: (newData: AnyObject) => any;

    hideColumns?: string[];

    /**
     * Used in:
     * Changing how table columns are displayed
     * Displaying additional custom computed columns
     */
    fieldConfigs?: FieldConfig<T>[] | (keyof T)[];

    title?: (row: T) => React.ReactNode;
    renderTitle?: (value: React.ReactNode, row: T) => React.ReactNode;
    heading?: {
      title: string;
      subtitle: React.ReactNode;
      icon: string;
    };
    children?: React.ReactNode;
    footer?: (row: T) => React.ReactNode;
    footerActions?: React.ReactNode;
    getActions?: (row: T) => React.ReactNode;
    onClose?: VoidFunction;

    enableInsert?: boolean;

    /**
     * If true then will not displays fields with null values
     * */
    excludeNulls?: boolean;

    smartFormProps?: NestedSmartFormProps;

    popupFixedStyle?: React.CSSProperties;

    showViewEditBtn?: boolean;
  };

const DEFAULT_VARIANT = "row-wrap";

export const SmartCard = <T extends AnyObject>(props: SmartCardProps<T>) => {
  const {
    className = "",
    style = {},
    fieldConfigs: _fieldConfigs,
    footer = null,
    title,
    renderTitle,
    onClose,
    defaultData,
    fullData,
    contentClassname = "",
    contentStyle = {},
    showViewEditBtn = true,
    enableInsert = true,
    cardMode = "details",
    flat = cardMode === "summary",
  } = props;

  const [variant, setVariant] = useState(props.variant ?? DEFAULT_VARIANT);
  const parsedFields = useFieldConfigParser(props as SmartCardProps);

  if (!parsedFields) {
    return <Loading />;
  }
  const { fieldConfigsWithColumns } = parsedFields;
  const table = props.tables.find((table) => table.name === props.tableName);
  const cardActions =
    table &&
    getCardActionColumns(
      fieldConfigsWithColumns.flatMap(({ fc }) =>
        fc.columnConfig && !fc.cardHeader ? [fc.columnConfig] : [],
      ),
      defaultData,
      table,
      props.methods,
    );
  const headerFields = fieldConfigsWithColumns.flatMap(({ fc }) =>
    fc.cardHeader ? [fc] : [],
  );
  const showHeaderControls = Boolean(
    onClose || cardActions?.headerButtons.length || headerFields.length,
  );
  const summaryRow =
    cardMode === "summary" &&
    headerFields.some(({ cardHeader }) => cardHeader?.isTitle);
  const header = (
    <SmartCardHeader
      heading={props.heading}
      fields={headerFields}
      table={table}
      row={defaultData}
      fullData={fullData}
      cardMode={cardMode}
      renderTitle={
        summaryRow && renderTitle ?
          (value) => renderTitle(value, defaultData)
        : undefined
      }
    />
  );
  const actions = (
    <SmartCardActions
      {...props}
      enableInsert={enableInsert}
      showViewEditBtn={showViewEditBtn}
      table={table}
      inline={showHeaderControls}
    />
  );

  const variantClass =
    variant === "row-wrap" ? "flex-row-wrap ai-start"
    : variant === "row" ? "flex-row ai-start"
    : "flex-col ai-start ";

  const bodyFields = fieldConfigsWithColumns.filter(
    ({ fc }) =>
      (!table || !fc.cardHeader) &&
      !fc.cardHeaderActionOnly &&
      cardActions?.bodyByColumn.get(fc.name) !== null,
  );
  const actionNodes: React.ReactNode[] = [];
  const fields = bodyFields.flatMap(({ name, fc, col: column }) => {
    const action = cardActions?.bodyByColumn.get(name);
    const valueNode =
      fc.render?.(defaultData[name], defaultData, fullData) ||
      action ||
      (column && <RenderValue column={column} value={defaultData[name]} />);
    if (action) {
      actionNodes.push(
        <div
          key={name}
          className={classOverride(
            "CardAction min-w-0 max-w-full",
            fc.className,
          )}
          style={fc.style}
        >
          {valueNode}
        </div>,
      );
      return [];
    }
    const labelText = fc.label ?? column?.label ?? column?.name ?? null;
    return {
      section: fc.cardSection,
      node:
        fc.renderMode === "full" ?
          <React.Fragment key={name}>{valueNode}</React.Fragment>
        : <SmartCardColumn
            key={name}
            className={fc.className}
            style={
              cardMode === "summary" && variant === "col" ?
                { ...fc.style, ...inlineCardLabelStyle }
              : fc.style
            }
            labelText={labelText}
            valueNode={valueNode}
            renderMode={fc.renderMode ?? "value"}
            labelTitle={getCardFieldTitle(
              fc.columnConfig?.nested,
              column?.udt_name,
              props.tables,
            )}
            info={column && getProperty(column, "hint")}
          />,
    };
  });

  actionNodes.push(...React.Children.toArray(props.footerActions));
  const bodyActions = <CardBodyActions actions={actionNodes} />;
  const rowFooter = footer?.(defaultData);
  const showFooter =
    cardMode !== "summary" &&
    (actionNodes.length > 0 || (onClose && rowFooter));

  return (
    <div
      className={classOverride(
        `SmartCard ${CARD_ITEM_CLASS} bg-color-0 relative ${onClose ? "flex-col min-h-0" : variantClass} `,
        className,
      )}
      style={{
        padding: 0,
        ...style,
        ...(flat && {
          width: "100%",
          boxShadow: "none",
          borderRadius: 0,
          borderColor: "var(--b-color)",
          borderWidth: fullData.index ? "1px 0 0" : 0,
        }),
      }}
    >
      <div className="flex-col min-w-0 min-h-0 f-1">
        {title?.(defaultData)}
        <FlexRow
          className="SmartCardHeaderRow w-full min-w-0 ai-start jc-end gap-p25 f-0"
          style={showHeaderControls ? undefined : { display: "contents" }}
        >
          {onClose && table && !props.heading && (
            <div className="f-0 mr-auto p-p5" title={table.label}>
              <SvgIcon icon={table.icon || "Table"} />
            </div>
          )}
          {showHeaderControls && header}
          {cardActions?.headerButtons}
          {actions}
        </FlexRow>
        <CardActionColumnsContext.Provider value={cardActions}>
          <ScrollFade
            className={classOverride(
              `SmartCardContent o-auto f-1 min-w-0 min-h-0 gap-card-fields parent-hover ${variantClass}`,
              contentClassname,
            )}
            style={contentStyle}
          >
            {!showHeaderControls && header}
            {props.children}
            {cardMode !== "summary" && fields.some(({ section }) => section) ?
              <SmartCardSections fields={fields} />
            : fields.map(({ node }) => node)}
            {cardMode === "summary" && bodyActions}
          </ScrollFade>
          {showFooter ?
            <FlexRowWrap className="SmartCardFooter bt b-color gap-p5 f-0">
              {rowFooter}
              {bodyActions}
            </FlexRowWrap>
          : cardMode === "summary" && rowFooter ?
            <div className="px-1 pb-p75">{rowFooter}</div>
          : rowFooter}
        </CardActionColumnsContext.Provider>
      </div>
    </div>
  );
};
