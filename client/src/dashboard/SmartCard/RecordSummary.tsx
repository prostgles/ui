import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { FlexCol, FlexRow, FlexRowWrap } from "@components/Flex";
import { MediaViewer } from "@components/MediaViewer/MediaViewer";
import { SvgIcon } from "@components/SvgIcon";
import React from "react";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { CardColumnValue } from "./CardColumnValue";
import { RenderValue } from "../SmartForm/SmartFormField/RenderValue";
import { Avatar } from "../W_Table/ColumnMenu/ColumnDisplayFormat/Avatar";
import { getColumnFormat } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { isEmptyColumnValue } from "../W_Table/ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";
import { RenderColumnValue } from "../W_Table/RenderColumn/RenderColumn";

type RecordSummaryColumn = Omit<ColumnConfigWithInfo, "label"> & {
  label?: React.ReactNode;
};

export const RecordSummary = <Column extends RecordSummaryColumn>({
  row,
  table,
  avatarColumn,
  avatarValue,
  headerColumn,
  subHeaderColumns,
  compact,
  hideEmptySubHeaders = true,
  renderHeader,
  renderSubHeader,
}: {
  row: Record<string, unknown>;
  table: DBSchemaTableWJoins;
  avatarColumn:
    | Pick<
        ColumnConfigWithInfo,
        | "name"
        | "format"
        | "info"
        | "style"
        | "nested"
        | "tsDataType"
        | "udt_name"
      >
    | undefined;
  avatarValue: unknown;
  headerColumn:
    | Pick<
        ColumnConfigWithInfo,
        "name" | "label" | "info" | "tsDataType" | "udt_name" | "nested"
      >
    | undefined;
  subHeaderColumns: Column[];
  compact: boolean;
  hideEmptySubHeaders?: boolean;
  renderHeader?: (renderedValue: React.ReactNode) => React.ReactNode;
  renderSubHeader?: (
    column: Column,
    renderedValue: React.ReactNode,
  ) => React.ReactNode;
}) => {
  const avatarFormat = avatarColumn && getColumnFormat(avatarColumn);
  const avatarUrl = typeof avatarValue === "string" ? avatarValue : undefined;
  const visibleSubHeaderColumns = subHeaderColumns.filter(
    (column) => !hideEmptySubHeaders || !isEmptyColumnValue(column, row),
  );
  const headerValue = headerColumn && (
    <CardColumnValue column={headerColumn} row={row} />
  );
  const HeaderLayout = compact ? FlexRow : FlexCol;
  const SubHeaderLayout = compact ? FlexRow : FlexRowWrap;

  return (
    <>
      {avatarColumn && avatarFormat?.type === "Avatar" ?
        <Avatar
          value={row[avatarColumn.name]}
          row={row}
          column={avatarColumn}
          table={table}
          params={avatarFormat.params}
        />
      : avatarUrl ?
        <MediaViewer
          style={{
            width: compact ? "2em" : "3em",
            height: compact ? "2em" : "3em",
            borderRadius: "50%",
            overflow: "hidden",
            ...(!compact && {
              flex: "none",
              alignSelf: "center",
              border: "1px solid var(--b-color)",
            }),
          }}
          url={avatarUrl}
          content_type="image"
        />
      : compact && table.icon ?
        <SvgIcon icon={table.icon} size={20} className="text-2" />
      : null}
      <HeaderLayout
        className={compact ? "f-1 max-w-fit gap-p5" : "f-1 min-w-0 gap-p25"}
        style={compact ? undefined : { overflowWrap: "anywhere" }}
      >
        {headerColumn && (
          <div
            className={compact ? "text-ellipsis ws-nowrap" : "w-full f-1"}
            title={compact ? undefined : getColumnLabel(headerColumn)}
            style={
              compact ? undefined : { fontWeight: "bold", fontSize: "1.1em" }
            }
          >
            {renderHeader ? renderHeader(headerValue) : headerValue}
          </div>
        )}
        {!!visibleSubHeaderColumns.length && (
          <SubHeaderLayout
            className={`RecordSummary_subHeader gap-p25 ${compact ? "min-w-0 text-2 font-12" : "w-full f-1 text-1"}`}
            style={compact ? undefined : { fontSize: "0.9em" }}
          >
            {visibleSubHeaderColumns.map((column, index) => (
              <FlexRow key={column.name} className="gap-p25 min-w-0 max-w-full">
                {index > 0 && <span className="f-0">·</span>}
                <div
                  className={compact ? "text-ellipsis" : "min-w-0"}
                  title={getColumnLabel(column)}
                >
                  {renderSubHeader ?
                    renderSubHeader(
                      column,
                      <RenderValue column={column} value={row[column.name]} />,
                    )
                  : column.nested ?
                    <CardColumnValue column={column} row={row} />
                  : column.name === avatarColumn?.name ?
                    <RenderValue column={column} value={row[column.name]} />
                  : <RenderColumnValue
                      column={{ ...column, label: getColumnLabel(column) }}
                      row={row}
                      table={table}
                      getValues={() => [row[column.name]]}
                      maxCellChars={undefined}
                      fontWeight={undefined}
                      hideIfNullOrEmpty={true}
                    />
                  }
                </div>
              </FlexRow>
            ))}
          </SubHeaderLayout>
        )}
      </HeaderLayout>
    </>
  );
};

const getColumnLabel = ({
  label,
  info,
  name,
}: Pick<RecordSummaryColumn, "label" | "info" | "name">) =>
  (typeof label === "string" && label) || info?.label || name;
