import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import type { FormFieldProps } from "@components/FormField/FormField";
import FormField from "@components/FormField/FormField";
import { FormFieldCodeEditor } from "@components/FormField/FormFieldCodeEditor";
import { JSONBSchemaA } from "@components/JSONBSchema/JSONBSchema";
import Loading from "@components/Loader/Loading";
import { SvgIcon } from "@components/SvgIcon";
import { mdiCodeJson, mdiDotsHorizontal, mdiFormSelect } from "@mdi/js";
import {
  isObject,
  type AnyObject,
  type PG_COLUMN_UDT_DATA_TYPE,
} from "prostgles-types";
import React, { useCallback, useState } from "react";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import { getPGIntervalAsText } from "../../W_SQL/customRenderers";
import type { ColumnDisplayConfig, SmartFormProps } from "../SmartForm";
import type {
  ColumnData,
  NewRowDataHandler,
} from "../SmartFormNewRowDataHandler";
import { SmartFormFieldFileSection } from "./SmartFormFieldFileSection";
import {
  SmartFormFieldForeignKey,
  type SmartFormFieldForeignKeyProps,
} from "./SmartFormFieldForeignKey";
import {
  SmartFormFieldLinkedData,
  useSmartFormFieldForeignDataState,
} from "./SmartFormFieldLinkedData";
import { getSmartFormFieldRightButtons } from "./SmartFormFieldRightButtons";
import {
  columnIsReadOnly,
  getInputAutocomplete,
  getInputType,
  parseValue,
  tsDataTypeFromUdtName,
} from "./fieldUtils";
import { useSmartFormFieldAsJSON } from "./useSmartFormFieldAsJSON";
import { useSmartFormFieldOnChange } from "./useSmartFormFieldOnChange";
import type { LocalMedia } from "@components/FileInput/FileInput";
import { FlexRow } from "@components/Flex";
import { AlertFieldEditor } from "../../W_Table/ManagedColumn/Alerts/AlertFieldEditor";
import { ColorPicker } from "../../W_Table/ColumnMenu/ColorPicker";
import { chipColorsFaded } from "@common/ColumnConfig/chipColors";
import { DEFAULT_ANNOTATION_COLOR } from "@common/managedTableSchema";
import type { SmartFormNewRowState } from "../useNewRowDataHandler";

export type SmartFormFieldValue = string | number | LocalMedia | null;

export type SmartFormFieldProps = Pick<
  SmartFormProps,
  "db" | "methods" | "tableName" | "jsonbSchemaWithControls" | "sql"
> & {
  maxWidth?: string;
  value: SmartFormFieldValue | undefined;
  newValue: ColumnData | undefined;
  row: AnyObject | undefined;
  action?: "update" | "insert" | "view";
  loading: boolean | undefined;
  column: SmartColumnInfo;
  style?: React.CSSProperties;
  placeholder?: string;
  multiSelect?: boolean;
  error?: any;
  rightContentAlwaysShow?: boolean;
  rightContent?: React.ReactNode;
  hideNullBtn?: boolean;
  sectionHeader?: string;
  tables: DBSchemaTableWJoins[];
  table: DBSchemaTableWJoins;
  enableInsert: boolean;
  newRowDataHandler: NewRowDataHandler;
  setForeignKeyDefault: SmartFormNewRowState["setForeignKeyDefault"];
  someColumnsHaveIcons: boolean;
};
export type SmartColumnInfo = DBSchemaTableWJoins["columns"][number] &
  ColumnDisplayConfig;

/**
 * Allows displaying and editing a single column from a SmartForm based on table schema and config
 */
export const SmartFormField = (props: SmartFormFieldProps) => {
  const {
    action,
    value,
    placeholder = "",
    multiSelect,
    column,
    hideNullBtn,
    sectionHeader,
    style,
    tableName,
    maxWidth = "100vw",
    db,
    row,
    tables,
    table,
    rightContentAlwaysShow,
    jsonbSchemaWithControls,
    enableInsert,
    newRowDataHandler,
    someColumnsHaveIcons,
    loading,
    sql,
  } = props;

  const onChange = useCallback(
    (newColData: ColumnData) => {
      return newRowDataHandler.setColumnData(column.name, newColData);
    },
    [newRowDataHandler, column.name],
  );

  const { onCheckAndChange, error } = useSmartFormFieldOnChange({
    onChange,
    column,
    table,
  });
  const [showDateInput, setShowDateInput] = useState(true);

  let rightIcons: React.ReactNode = getSmartFormFieldRightButtons({
    ...props,
    onChange: onCheckAndChange,
    showDateInput: {
      value: !!showDateInput,
      onChange: setShowDateInput,
    },
  });
  const [collapsed, setCollapsed] = useState(true);
  const [alertMode, setAlertMode] = useState<"form" | "json">("form");

  const renderAsJSON = useSmartFormFieldAsJSON({
    column,
    tableName,
    jsonbSchemaWithControls,
    value,
  });

  const readOnly = columnIsReadOnly(action, column);
  const autofillLookups =
    action === "insert" && !readOnly && !column.has_default;
  const foreignDataState = useSmartFormFieldForeignDataState({
    readOnly,
    row,
    column,
    action,
    db,
    enableInsert,
    tables,
  });

  if (readOnly) rightIcons = null;
  let hint = column.hint;
  if (
    !readOnly &&
    column.has_default &&
    column.is_pkey &&
    action === "insert"
  ) {
    hint = hint || "Column has default value. Can leave empty";
    if (collapsed) {
      return (
        <Btn
          className="mt-1"
          style={{
            marginLeft: someColumnsHaveIcons ? "24px" : undefined,
          }}
          title="Expand"
          iconPath={mdiDotsHorizontal}
          onClick={() => {
            setCollapsed(!collapsed);
          }}
        />
      );
    }
  }

  let parsedValue;
  try {
    parsedValue = parseValue(column, value);
  } catch {
    parsedValue = value;
  }
  if (readOnly && column.udt_name === "interval" && isObject(value)) {
    parsedValue = getPGIntervalAsText(value);
  }

  let type = getInputType(column).toLowerCase();
  if (type.startsWith("date") && !showDateInput) {
    type = "text";
  }

  let arrayType: FormFieldProps<"text">["arrayType"];
  if (column.tsDataType.endsWith("[]") && !column.tsDataType.includes("any")) {
    const elemTSType = tsDataTypeFromUdtName(column.element_udt_name ?? "text");
    arrayType = {
      tsDataType: elemTSType,
      udt_name:
        (column.element_udt_name as PG_COLUMN_UDT_DATA_TYPE | undefined) ??
        "text",
    };
  }

  const cantUpdate = readOnly && action === "update";

  const ftableIcon =
    column.icon ?? foreignDataState?.insertAndSearchState?.ftableInfo?.icon;
  const id = tableName + "-" + column.name;
  const internalFormat = column.defaultRenderAs?.params;
  return (
    <>
      {sectionHeader && (
        <h4
          className="noselect"
          style={{
            marginBottom: "0.5em",
          }}
        >
          {sectionHeader}
        </h4>
      )}
      <FormField
        id={id}
        data-key={column.name}
        leftIcon={
          <SmartFormFieldIcon
            icon={ftableIcon}
            someColumnsHaveIcons={someColumnsHaveIcons}
          />
        }
        label={column.hideLabel ? "" : column.label}
        data-command="SmartFormField"
        style={style}
        className={cantUpdate ? " cursor-default " : ""}
        inputClassName={cantUpdate ? " cursor-default " : ""}
        maxWidth={maxWidth}
        inputStyle={{
          minWidth: 0,
          ...(type === "checkbox" ? { padding: "1px" } : {}),
        }}
        asJSON={
          internalFormat?.component === "Alert" && alertMode === "form" ?
            undefined
          : renderAsJSON?.component
        }
        showFullScreenToggle={renderAsJSON?.component === "codeEditor"}
        labelRightContent={
          internalFormat?.component === "Alert" && (
            <Btn
              title={alertMode === "form" ? "Show JSON" : "Show form"}
              iconPath={alertMode === "form" ? mdiCodeJson : mdiFormSelect}
              variant="icon"
              size="nano"
              onClick={() =>
                setAlertMode((mode) => (mode === "form" ? "json" : "form"))
              }
            />
          )
        }
        inputContent={
          (
            table.managedTableType === "file-annotations" &&
            column.name === "color"
          ) ?
            <ColorPicker
              title="Annotation color"
              value={
                typeof value === "string" ? value : DEFAULT_ANNOTATION_COLOR
              }
              palette={chipColorsFaded.map(({ color }) => color)}
              required={true}
              btnProps={{
                disabledInfo: readOnly && "Color is read-only",
                title: "Annotation color",
              }}
              onChange={onCheckAndChange}
            />
          : internalFormat?.component === "Alert" ?
            <AlertFieldEditor
              mode={alertMode}
              field={internalFormat.field}
              value={value}
              onChange={onCheckAndChange}
              readOnly={readOnly}
              column={column}
              db={db}
              tables={tables}
              row={row}
              asJSON={renderAsJSON}
            />
          : renderAsJSON?.component === "JSONBSchema" ?
            <JSONBSchemaA
              autofillLookups={autofillLookups}
              db={db}
              schema={renderAsJSON.jsonbSchema}
              tables={tables}
              {...renderAsJSON.opts}
              value={value}
              onChange={onCheckAndChange}
            />
          : renderAsJSON?.component === "codeEditor" ?
            loading ?
              <Loading />
            : <FormFieldCodeEditor
                asJSON={renderAsJSON}
                //@ts-ignore
                value={value}
                onChange={onCheckAndChange}
                readOnly={readOnly}
              />

          : foreignDataState?.showSmartFormFieldForeignKey && (
              <SmartFormFieldForeignKey
                {...foreignDataState}
                id={id}
                key={column.name}
                column={column as SmartFormFieldForeignKeyProps["column"]}
                db={db}
                readOnly={readOnly}
                onChange={onChange}
                onAutofill={
                  autofillLookups && !column.file ?
                    (key) => props.setForeignKeyDefault(column.name, key)
                  : undefined
                }
                tables={tables}
                value={value}
                row={row}
                newRowDataHandler={newRowDataHandler}
                table={table}
              />
            )

        }
        key={column.name}
        placeholder={placeholder}
        //@ts-ignore
        type={type}
        autoComplete={getInputAutocomplete(column)}
        value={parsedValue ?? null}
        rawValue={value}
        title={cantUpdate ? "You are not allowed to update this field" : ""}
        asTextArea={
          column.tsDataType === "string" &&
          typeof value === "string" &&
          (value.length > 50 || value.split("\n").length > 1)
        }
        readOnly={readOnly}
        multiSelect={multiSelect}
        onChange={onCheckAndChange}
        error={props.error || error}
        arrayType={arrayType}
        rightIcons={rightIcons}
        rightContent={
          foreignDataState?.insertAndSearchState &&
          action &&
          row && (
            <SmartFormFieldLinkedData
              {...props}
              sql={sql}
              state={foreignDataState.insertAndSearchState}
              action={action}
              row={row}
              column={column}
              tableInfo={table}
              jsonbSchemaWithControls={jsonbSchemaWithControls}
              hideNullBtn={hideNullBtn}
              newRowDataHandler={newRowDataHandler}
              readOnly={readOnly}
            />
          )
        }
        rightContentAlwaysShow={rightContentAlwaysShow}
        labelAsValue={true}
        nullable={column.is_nullable}
        inputProps={{ min: column.min, max: column.max }}
        hint={hint}
        hideClearButton={hideNullBtn}
      />
      {!column.file ? null : (
        <FlexRow className="SmartFormField_SmartFormFieldFileSection gap-0">
          <SmartFormFieldIcon
            icon={undefined}
            someColumnsHaveIcons={someColumnsHaveIcons}
          />
          {typeof value === "number" ?
            <ErrorComponent error={"Unexpected number data type"} />
          : <SmartFormFieldFileSection
              db={db}
              table={table}
              columnName={column.name}
              row={row}
              media={value}
            />
          }
        </FlexRow>
      )}
    </>
  );
};

export const SmartFormFieldIcon = ({
  icon,
  someColumnsHaveIcons,
}: {
  icon: string | undefined;
  someColumnsHaveIcons: boolean;
}) => {
  return icon ?
      <SvgIcon className="f-0 text-1 mr-p5" icon={icon} />
    : someColumnsHaveIcons && (
        <div
          className="mt-p25 mr-p5"
          style={{
            width: "24px",
            height: "24px",
          }}
        />
      );
};
