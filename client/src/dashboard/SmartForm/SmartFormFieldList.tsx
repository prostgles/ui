import { classOverride, FlexCol, FlexRow } from "@components/Flex";
import { Label } from "@components/Label";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";
import {
  getPossibleNestedInsert,
  isObject,
  type AnyObject,
} from "prostgles-types";
import React, { useMemo } from "react";
import type { DBSchemaTablesWJoins } from "../Dashboard/dashboardUtils";
import type { SmartFormProps } from "./SmartForm";
import {
  SmartFormField,
  SmartFormFieldIcon,
  type SmartColumnInfo,
} from "./SmartFormField/SmartFormField";
import { SmartFormFileSection } from "./SmartFormFileSection";
import type { NewRow, NewRowDataHandler } from "./SmartFormNewRowDataHandler";
import type { SmartFormState } from "./useSmartForm";
import type { SmartFormModeState } from "./useSmartFormMode";

type P = Pick<
  SmartFormProps,
  | "sql"
  | "tableName"
  | "tables"
  | "db"
  | "defaultData"
  | "label"
  | "contentClassname"
  | "asPopup"
  | "enableInsert"
  | "jsonbSchemaWithControls"
  | "hideNullBtn"
  | "methods"
> &
  SmartFormModeState &
  Pick<SmartFormState, "error" | "errors" | "setForeignKeyDefault"> & {
    newRowDataHandler: NewRowDataHandler;
    newRowData: NewRow | undefined;
    row: AnyObject;
    table: DBSchemaTablesWJoins[number];
    displayedColumns: SmartColumnInfo[];
  };

export const SmartFormFieldList = (props: P) => {
  const {
    tableName,
    jsonbSchemaWithControls,
    enableInsert = true,
    db,
    tables,
    contentClassname,
    newRowDataHandler,
    table,
    row,
    mode,
    displayedColumns,
    error,
    errors,
    modeType,
    methods,
    newRowData,
    sql,
  } = props;

  const hideNullBtn = mode.type === "view" || props.hideNullBtn;
  const someColumnsHaveIcons = useMemo(() => {
    return displayedColumns.some((c) => {
      if (c.icon) return true;
      const ref = getPossibleNestedInsert(c, tables);
      return Boolean(
        ref && tables.some((t) => t.name === ref.ftable && t.icon),
      );
    });
  }, [displayedColumns, tables]);

  const canChooseFile =
    table.fileTableName &&
    (modeType === "insert" ||
      (mode.type === "update" && mode.tableHandlerUpdate));

  return (
    <ScrollFade
      className={classOverride(
        "SmartFormFieldList flex-col f-1 o-auto min-h-0 min-w-0 pb-1 gap-1 pl-1 pr-2" +
          (props.asPopup ? " pt-1" : ""),
        contentClassname,
      )}
    >
      {/* {!!geographyData.length && (
        <DeckGLMap
          geoJsonLayers={geographyData.map((d) => {
            return {
              features: d.value,
              id: d.column.name,
              label: d.column.name,
            };
          })}
          basemapDesaturate={0}
          basemapOpacity={1}
          dataOpacity={1}
          edit={undefined}
          geoJsonLayersDataFilterSignature=""
        />
      )} */}
      {table.isFileTable && !("loading" in mode && mode.loading) && (
        <FlexRow className="gap-0 f-0 min-w-0">
          <SmartFormFieldIcon
            icon={undefined}
            someColumnsHaveIcons={someColumnsHaveIcons}
          />
          <FlexCol className="f-1 min-w-0">
            <SmartFormFileSection
              key={row.id ?? tableName}
              db={db}
              tables={tables}
              savedRow={
                mode.type === "view" || mode.type === "update" ?
                  mode.currentRow
                : props.defaultData
              }
              selectedFile={
                row.data instanceof File ?
                  {
                    data: row.data,
                    original_name: row.original_name ?? row.data.name,
                    original_last_modified: row.original_last_modified,
                  }
                : undefined
              }
              newRowDataHandler={canChooseFile ? newRowDataHandler : undefined}
            />
          </FlexCol>
        </FlexRow>
      )}
      {displayedColumns.map((c, i) => {
        const rawValue = row[c.name];
        const newValue = newRowData?.[c.name];
        const formFieldStyle: React.CSSProperties =
          !c.sectionHeader ? {} : { marginTop: "1em" };

        if (c.onRender) {
          const columnNode = c.onRender(rawValue, (newVal) =>
            newRowDataHandler.setColumnData(c.name, {
              type: "column",
              value: newVal,
            }),
          );
          return (
            <FlexCol
              key={c.name}
              style={formFieldStyle}
              className="SmartFormField_CustomRender gap-p25"
            >
              <Label variant="normal">{c.label}</Label>
              {columnNode}
            </FlexCol>
          );
        }

        return (
          <SmartFormField
            key={i}
            tables={tables}
            sql={sql}
            db={db}
            tableName={tableName}
            table={table}
            action={modeType}
            loading={
              mode.type === "update" || mode.type === "view" ?
                mode.loading
              : undefined
            }
            column={c}
            value={rawValue}
            newValue={newValue}
            row={row}
            jsonbSchemaWithControls={jsonbSchemaWithControls}
            error={
              errors[c.name] ??
              (isObject(error) && error.column === c.name ? error : undefined)
            }
            rightContentAlwaysShow={false}
            methods={methods}
            hideNullBtn={hideNullBtn}
            sectionHeader={c.sectionHeader}
            style={formFieldStyle}
            enableInsert={enableInsert}
            newRowDataHandler={newRowDataHandler}
            setForeignKeyDefault={props.setForeignKeyDefault}
            someColumnsHaveIcons={someColumnsHaveIcons}
          />
        );
      })}
    </ScrollFade>
  );
};
