import {
  columnDisplayFormatSchema,
  type UserColumnFormat,
} from "@common/columnDisplayFormat.schema";
import { getConnectionPaths, type DeepWriteable } from "@common/utils";
import { FlexCol } from "@components/Flex";
import { JSONBSchema } from "@components/JSONBSchema/JSONBSchema";
import { InfoRow } from "@components/InfoRow";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { _PG_date, includes, type DBSchemaTable } from "prostgles-types";
import React, { useMemo } from "react";
import { Link } from "react-router";
import type { Prgl } from "src/App";
import type { DBSchemaTablesWJoins } from "../../../Dashboard/dashboardUtils";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { UpdateColumnGlobalConfig } from "../UpdateColumnGlobalConfig";
import type { NestedDisplay } from "@common/ColumnConfig/ColumnConfig";
import { getFormatOptions } from "./columnFormatUtils";
import { getColumnDrillDownDisabledInfo } from "./getColumnDrillDownDisabledInfo";

import { ActionColumnsControls } from "./ActionColumnsControls";
import { ActionFormatControls } from "./ActionFormatControls";

type P = {
  db: Prgl["db"];
  column: ColumnConfigWithInfo;
  parentDisplay?: NestedDisplay["type"];
  table: DBSchemaTable;
  tables: DBSchemaTablesWJoins;
  onChange: (newFormat: UserColumnFormat | undefined) => void;
};

export const ColumnDisplayFormat = ({
  column,
  table,
  tables,
  onChange,
  db,
  parentDisplay,
}: P) => {
  const { connection } = usePrgl();
  const internalFormat = column.info?.defaultRenderAs;
  const schema = useMemo(() => {
    const schemaWithoutAllowedValues = {
      ...columnDisplayFormatSchema,
    } as DeepWriteable<typeof columnDisplayFormatSchema>;
    const allowedFormatTypes = getFormatOptions(
      column.info ?? column.computedConfig,
    );
    const textCols = table.columns
      .filter((c) => c.tsDataType === "string")
      .map((c) => c.name);
    const timestampColumns = table.columns
      .filter(
        (column) =>
          column.select && _PG_date.some((type) => type === column.udt_name),
      )
      .map((column) => column.name);
    const userFormatSchemas = schemaWithoutAllowedValues.oneOfType
      .map((t) => {
        if (
          t.type.enum[0] === "URL" &&
          "params" in t &&
          "type" in t.params &&
          "urlColumn" in t.params.type
        ) {
          const urlSchema = {
            ...t,
            type: { ...t.type, enum: ["URL"] as const },
            params: {
              optional: true as const,
              type: {
                ...t.params.type,
                urlColumn: {
                  ...t.params.type.urlColumn,
                  allowedValues: textCols,
                },
              },
            },
          };
          return urlSchema;
        }
        if (
          t.type.enum[0] === "Avatar" &&
          "params" in t &&
          "type" in t.params &&
          "firstNameColumn" in t.params.type
        ) {
          return {
            ...t,
            type: { ...t.type, enum: ["Avatar"] as const },
            params: {
              optional: true as const,
              type: {
                firstNameColumn: {
                  ...t.params.type.firstNameColumn,
                  allowedValues: textCols,
                },
                lastNameColumn: {
                  ...t.params.type.lastNameColumn,
                  allowedValues: textCols,
                },
              },
            },
          };
        }
        if (
          t.type.enum[0] === "Stopwatch" &&
          "params" in t &&
          "type" in t.params &&
          "startColumn" in t.params.type
        ) {
          const stopwatchSchema = {
            ...t,
            type: { ...t.type, enum: ["Stopwatch"] as const },
            params: {
              type: {
                ...t.params.type,
                startColumn: {
                  ...t.params.type.startColumn,
                  allowedValues: timestampColumns,
                },
                endColumn: {
                  ...t.params.type.endColumn,
                  allowedValues: timestampColumns,
                },
              },
            },
          };
          return stopwatchSchema;
        }
        if ("params" in t) {
          if (t.type.enum[0] === "Currency") {
            // @ts-ignore
            t.params.oneOfType[1].currencyCodeField.allowedValues = textCols;
            // @ts-ignore
            t.params.oneOfType[0].currencyCode.allowedValues =
              getCurrencyCodes().map((c) => ({
                label: c.symbol !== c.code ? `${c.code} (${c.symbol})` : c.code,
                value: c.code,
                subLabel: c.country,
              }));
          } else if (t.type.enum[0] === "Media") {
            // @ts-ignore
            t.params.type.contentType.oneOfType[2]!.contentTypeColumnName.allowedValues =
              textCols;
          }
        }

        return t;
      })
      .filter((t) =>
        allowedFormatTypes.some((type) => includes(t.type.enum, type)),
      );
    return {
      ...schemaWithoutAllowedValues,
      oneOfType: [
        ...(internalFormat ?
          [
            {
              type: {
                enum: ["Internal"] as const,
                title: "Format",
                description: "Use the schema-provided internal format",
              },
            },
          ]
        : []),
        ...userFormatSchemas,
      ],
    };
  }, [column, internalFormat, table.columns]);
  const drillDownDisabledInfo =
    column.display === "drillable-records" &&
    getColumnDrillDownDisabledInfo(column, parentDisplay);

  if (column.format?.type === "ActionColumns") {
    return (
      <ActionColumnsControls
        table={table}
        value={column.format}
        onChange={onChange}
      />
    );
  }

  if (column.format?.type === "Action") {
    return (
      <ActionFormatControls
        table={table}
        value={column.format}
        onChange={onChange}
      />
    );
  }

  return (
    <FlexCol>
      <JSONBSchema
        schema={schema}
        db={db}
        tables={tables}
        value={
          column.format ?? (internalFormat ? { type: "Internal" } : undefined)
        }
        onChange={(format) => {
          onChange(format.type === "Internal" ? undefined : format);
        }}
      />
      {drillDownDisabledInfo && (
        <InfoRow color="warning">{drillDownDisabledInfo}</InfoRow>
      )}
      {column.format?.type === "Media" && (
        <Link to={getConnectionPaths(connection, "security").config}>
          Content Security Policy settings
        </Link>
      )}
      <UpdateColumnGlobalConfig tableName={table.name} column={column} />
    </FlexCol>
  );
};

const getCurrencyCodes = () => {
  // Get all ISO currency codes
  const currencies = Intl.supportedValuesOf("currency");

  const data: {
    code: string;
    country: string;
    symbol: string;
  }[] = [];

  for (const code of currencies) {
    try {
      const region = new Intl.DisplayNames(["en"], { type: "region" }).of(
        code.slice(0, 2).toUpperCase(),
      );
      const symbol = (0)
        .toLocaleString("en", { style: "currency", currency: code })
        .replace(/\d|[.,\s]/g, "")
        .trim();

      data.push({ code, country: region || "Unknown", symbol });
    } catch (e) {
      console.warn("Could not get currency for code", code, e);
    }
  }

  return data;
};
