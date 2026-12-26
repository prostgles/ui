import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { getProstglesMCPFullToolName } from "@common/mcpUtils";
import { recordReferenceTool } from "@common/recordLinks";
import { MonacoCodeInMarkdown } from "@components/Chat/MonacoCodeInMarkdown/MonacoCodeInMarkdown";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import Loading from "@components/Loader/Loading";
import { SvgIcon } from "@components/SvgIcon";
import { Pagination, usePagination } from "@components/Table/Pagination";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { isDefined, isEmpty, isObject, tryCatchV2 } from "prostgles-types";
import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { DBSchemaTableWJoins } from "src/dashboard/Dashboard/dashboardUtils";
import { getCardLayoutFieldConfigs } from "src/dashboard/SmartCard/getCardLayoutFieldConfigs";
import {
  SmartCard,
  type ParsedFieldConfig,
} from "src/dashboard/SmartCard/SmartCard";
import { SmartCardList } from "src/dashboard/SmartCardList/SmartCardList";
import { getSmartCardListHeading } from "src/dashboard/SmartCardList/SmartCardListHeading";
import { isEmptyColumnValue } from "src/dashboard/W_Table/ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";
import type { ProstglesMCPToolsProps } from "../ProstglesToolUseMessage";
import { useToolUseResultString } from "./common/useToolUseResultString";
import { getReturnedKey, useUpdatedRows } from "./useUpdatedRows";

export const DatabaseToolCall = ({
  toolUseContent: { name, input },
  resultContent,
  isShownInToolUseRequest,
  onShowJSON,
  setPopupHeading,
}: ProstglesMCPToolsProps & {
  onShowJSON?: VoidFunction;
  setPopupHeading?: (
    heading: ReturnType<typeof getSmartCardListHeading> | undefined,
  ) => void;
}) => {
  const prgl = usePrgl();
  const { db, tables, methods, sql } = prgl;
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

  /* MCP serializes a missing result as "{}". */
  const noResult =
    (cardData === undefined && !resultString) ||
    (isObject(cardData) && isEmpty(cardData));
  const isSuccessfulUpdate =
    name === getProstglesMCPFullToolName("db", "update") &&
    !!resultContent &&
    !resultContent.is_error;
  const showUpdateInput = isSuccessfulUpdate && noResult;
  const rows =
    noResult ? undefined
    : Array.isArray(cardData) && cardData.every(isObject) ? cardData
    : isObject(cardData) ? [cardData]
    : undefined;

  /* Match only the rows originally returned, even if the query now matches others. */
  const isFindResult =
    name === recordReferenceTool && !resultContent?.is_error && !!rows?.length;
  const recordKeys =
    isFindResult && table && db[table.name]?.find ?
      rows.map((row) => getReturnedKey(table, row, input?.select))
    : undefined;
  const liveFilter =
    recordKeys?.every(isDefined) ? { $or: recordKeys } : undefined;
  const liveTable = liveFilter && table;
  const liveTitle = liveTable && `${liveTable.label} · Live data`;
  const [countTarget, setCountTarget] = useState<HTMLOutputElement | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!setPopupHeading || !liveTable) {
      return;
    }
    setPopupHeading(
      getSmartCardListHeading({
        table: liveTable,
        title: liveTitle,
        countRef: setCountTarget,
      }),
    );
    return () => setPopupHeading(undefined);
  }, [liveTable, liveTitle, setPopupHeading]);

  const showJSON = showUpdateInput || (isFindResult && !liveFilter);
  useEffect(() => {
    if (showJSON) {
      onShowJSON?.();
    }
  }, [showJSON, onShowJSON]);

  const rowCount = rows?.length;
  const { limit, offset, page, onPageChange } = pagination;
  const pageRows = rows?.slice(offset, offset + limit) ?? [];
  const updatedRows = useUpdatedRows({
    table,
    updateInput: isSuccessfulUpdate ? input : undefined,
    rows: pageRows,
  });
  useEffect(() => {
    if (rowCount === undefined) {
      return;
    }
    const lastPage = Math.max(0, Math.ceil(rowCount / limit) - 1);
    if (page > lastPage) {
      onPageChange(lastPage);
    }
  }, [limit, onPageChange, page, rowCount]);

  if ((!resultContent && !insertData) || showUpdateInput) {
    return isShownInToolUseRequest || showUpdateInput ?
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

  if (updatedRows.isLoading) {
    return <Loading />;
  }
  if (!rows) {
    return noResult ?
        <InfoRow color="info">No result returned</InfoRow>
      : <DatabaseToolCallValue
          value={cardData === undefined ? resultString : cardData}
        />;
  }

  const noRecords = <InfoRow color="info">No records</InfoRow>;
  if (liveFilter && table) {
    return (
      <SmartCardList
        {...prgl}
        className="DatabaseToolCall"
        tableName={table.name}
        title={setPopupHeading ? undefined : liveTitle}
        headerTargets={
          setPopupHeading && { count: countTarget, controls: null }
        }
        filter={liveFilter}
        realtime={!!db[table.name]?.subscribe}
        showTopBar={false}
        noDataComponent={noRecords}
      />
    );
  }

  /* Always show the changed fields, even when the regular card omits them. */
  const cardTable =
    isSuccessfulUpdate && table?.card?.excludeFromAdditional ?
      { ...table, card: { ...table.card, excludeFromAdditional: [] } }
    : table;
  return (
    <FlexCol className="DatabaseToolCall gap-p5">
      <FlexRow className="gap-p5">
        {table?.icon && <SvgIcon icon={table.icon} size={24} />}
        <h4 className="m-0">{`${table?.label ?? tableName} (${rows.length})`}</h4>
      </FlexRow>
      {!!updatedRows.error && <ErrorComponent error={updatedRows.error} />}
      {!rows.length && noRecords}
      {pageRows.map((returnedRow, index) => {
        const currentRow = updatedRows.data?.[index];
        const row = currentRow ?? returnedRow;
        return (
          <SmartCard
            key={offset + index}
            db={db}
            tables={tables}
            methods={methods}
            sql={sql}
            tableName={tableName}
            columns={table?.columns ?? []}
            defaultData={row}
            fullData={{ rows, index: offset + index }}
            footer={
              currentRow ?
                () => <span className="text-2 text-sm">Current record</span>
              : undefined
            }
            showViewEditBtn={false}
            cardMode="expanded"
            fieldConfigs={getResultFieldConfigs(cardTable, row)}
          />
        );
      })}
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
