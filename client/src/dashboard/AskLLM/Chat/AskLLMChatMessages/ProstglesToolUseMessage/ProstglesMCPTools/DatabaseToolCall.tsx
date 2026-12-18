import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { getProstglesMCPFullToolName } from "@common/mcpUtils";
import { MonacoCodeInMarkdown } from "@components/Chat/MonacoCodeInMarkdown/MonacoCodeInMarkdown";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import Loading from "@components/Loader/Loading";
import { SvgIcon } from "@components/SvgIcon";
import { Pagination, usePagination } from "@components/Table/Pagination";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { isObject, tryCatchV2 } from "prostgles-types";
import React, { useMemo, useEffect } from "react";
import type { DBSchemaTableWJoins } from "src/dashboard/Dashboard/dashboardUtils";
import { getCardLayoutFieldConfigs } from "src/dashboard/SmartCard/getCardLayoutFieldConfigs";
import {
  SmartCard,
  type ParsedFieldConfig,
} from "src/dashboard/SmartCard/SmartCard";
import { isEmptyColumnValue } from "src/dashboard/W_Table/ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";
import type { ProstglesMCPToolsProps } from "../ProstglesToolUseMessage";
import { useToolUseResultString } from "./common/useToolUseResultString";

export const DatabaseToolCall = ({
  toolUseContent: { name, input },
  resultContent,
  isShownInToolUseRequest,
}: ProstglesMCPToolsProps) => {
  const { db, tables, methods, sql } = usePrgl();
  const resultString = useToolUseResultString(resultContent);
  const isInsert =
    name === getProstglesMCPFullToolName("db", "insert") ||
    name === getProstglesMCPFullToolName("db", "insertMany");
  const insertData = isInsert ? input?.data : undefined;

  const cardData = useMemo(() => {
    if (insertData) return insertData;
    if (!resultContent) return;
    if (
      "structuredContent" in resultContent &&
      resultContent.structuredContent !== undefined
    ) {
      return resultContent.structuredContent;
    }
    return tryCatchV2(() => JSON.parse(resultString ?? "") as unknown).data;
  }, [insertData, resultContent, resultString]);

  const pagination = usePagination(25);
  const tableName = typeof input?.tableName === "string" ? input.tableName : "";
  const table = tables.find((table) => table.name === tableName);

  const rows =
    Array.isArray(cardData) && cardData.every(isObject) ? cardData
    : isObject(cardData) ? [cardData]
    : undefined;

  useEffect(() => {
    if (!rows) return;
    const lastPage = Math.max(0, Math.ceil(rows.length / pagination.limit) - 1);
    if (pagination.page > lastPage) {
      pagination.onPageChange(lastPage);
    }
  }, [
    pagination.limit,
    pagination.onPageChange,
    pagination.page,
    rows?.length,
  ]);

  if (!resultContent && !insertData) {
    return isShownInToolUseRequest ?
        <MonacoCodeInMarkdown
          title={tableName ? `Input · ${tableName}` : "Input"}
          codeString={JSON.stringify(input, null, 2)}
          language="json"
          style={{ height: "min(300px, 45vh)", minWidth: 0, flex: "none" }}
          codeHeader={undefined}
          sqlHandler={undefined}
          loadedSuggestions={undefined}
        />
      : <Loading />;
  }
  if (resultContent?.is_error) {
    return <ErrorComponent error={resultString || "Tool call failed"} />;
  }

  if (!rows) {
    return cardData === undefined && !resultString ?
        <InfoRow color="info">No result returned</InfoRow>
      : <DatabaseToolCallValue
          value={cardData === undefined ? resultString : cardData}
        />;
  }

  return (
    <FlexCol className="DatabaseToolCall gap-p5">
      <FlexRow className="gap-p5">
        {table?.icon && <SvgIcon icon={table.icon} size={24} />}
        <h4 className="m-0">{`${table?.label ?? tableName} (${rows.length})`}</h4>
      </FlexRow>
      {!rows.length && <InfoRow color="info">No records</InfoRow>}
      {rows
        .slice(pagination.offset, pagination.offset + pagination.limit)
        .map((row, index) => (
          <SmartCard
            key={pagination.offset + index}
            db={db}
            tables={tables}
            methods={methods}
            sql={sql}
            tableName={tableName}
            columns={table?.columns ?? []}
            defaultData={row}
            fullData={{ rows, index: pagination.offset + index }}
            showViewEditBtn={false}
            cardMode="expanded"
            fieldConfigs={getResultFieldConfigs(table, row)}
          />
        ))}
      <Pagination {...pagination} totalRows={rows.length} />
    </FlexCol>
  );
};

const getResultFieldConfigs = (
  table: DBSchemaTableWJoins | undefined,
  row: Record<string, unknown>,
): ParsedFieldConfig[] => {
  const columns = Object.keys(row).map((name): ColumnConfigWithInfo => {
    const info = table?.columns.find((column) => column.name === name);
    const config = table?.columnConfigs?.[name];
    return {
      name,
      info,
      label: config?.label ?? info?.label ?? name,
      format: config?.format ?? info?.renderAs,
      tsDataType: info?.tsDataType ?? "any",
      udt_name: info?.udt_name ?? "jsonb",
    };
  });
  const fields: ParsedFieldConfig[] =
    table?.card ?
      getCardLayoutFieldConfigs(table, columns, "expanded")
    : columns;
  return fields.map(({ name, label, cardHeader, cardSection, style }) => ({
    name,
    label,
    cardHeader:
      (
        cardHeader?.isAvatar &&
        cardHeader.column.format?.type === "Avatar" &&
        isEmptyColumnValue(cardHeader.column, row)
      ) ?
        { ...cardHeader, isAvatar: false }
      : cardHeader,
    cardSection,
    style: {
      width: table?.card ? undefined : "100%",
      ...style,
      maxHeight: "none",
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
    },
    renderMode: "valueNode",
    render: (value: unknown) => <DatabaseToolCallValue value={value} />,
  }));
};

const DatabaseToolCallValue = ({ value }: { value: unknown }) => {
  const formattedValue = useMemo(
    () => (typeof value === "string" ? value : JSON.stringify(value, null, 2)),
    [value],
  );
  if (!formattedValue || formattedValue.length <= 2000) {
    return <span className="font-16 text-0 ws-pre-wrap">{formattedValue}</span>;
  }
  return (
    <MonacoCodeInMarkdown
      codeString={formattedValue}
      language={typeof value === "string" ? "text" : "json"}
      style={{ height: 300, minWidth: 0, width: "100%", flex: "none" }}
      codeHeader={undefined}
      sqlHandler={undefined}
      loadedSuggestions={undefined}
    />
  );
};
