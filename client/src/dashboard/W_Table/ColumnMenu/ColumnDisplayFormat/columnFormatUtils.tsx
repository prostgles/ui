import type { TableWindowInsertModel } from "@common/DashboardTypes";
import type { InternalColumnFormat } from "@common/managedTableSchema";
import { HTML_COLUMN_ALLOWED_STYLES } from "@common/htmlColumnStyles";
import { getAge } from "@common/utils";
import { SvgIcon } from "@components/SvgIcon";
import { FlexRowWrap } from "@components/Flex";
import { MarkdownWithPluginsPopupBtn } from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import type {
  FILE_TABLE_SELECT,
  FilesTableRow,
} from "@components/MediaViewer/managedTableUtils";
import { MediaViewer } from "@components/MediaViewer/MediaViewer";
import { MonacoLogsWithFullscreen } from "@components/MonacoLogs/MonacoLogsWithFullscreen";
import { QRCodeImage } from "@components/QRCodeImage";
import {
  includes,
  isObject,
  omitKeys,
  type AnyObject,
  type DBSchemaTable,
  type ValidatedColumnInfo,
} from "prostgles-types";
import React from "react";
import sanitizeHtml from "sanitize-html";
import { DoclingDocumentViewerPopupBtn } from "src/dashboard/AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/DoclingConvertedDocument/DoclingDocumentViewerPopupBtn";
import type { DBSchemaTableWithOptions } from "src/dashboard/Dashboard/getTables";
import { dateAsYMD_Time } from "../../../Charts";
import { PrglContext } from "@pages/ProjectConnection/PrglContextProvider";
import { getAuditExecutionName } from "../../../AuditTrail/getAuditExecutionName";
import { RenderValue } from "../../../SmartForm/SmartFormField/RenderValue";
import { StyledInterval } from "../../../W_SQL/customRenderers";
import type {
  RenderColumnProps,
  RenderedColumn,
} from "../../RenderColumn/RenderColumn";
import {
  getColumnButtonColors,
  getColumnValueStyle,
} from "../../RenderColumn/StyledTableColumn";

import { FileAnnotationViewer } from "../../ManagedColumn/FileAnnotationViewer";
import { AlertFieldSummary } from "../../ManagedColumn/Alerts/AlertFieldSummary";
import { ActionColumns } from "./ActionColumns";
import { JSONDiffPopup } from "./JSONDiffPopup";
import { JSONSummary } from "./JSONSummary";
import {
  getColumnFormat,
  getJSONDiffDataKey,
  getMappedValueColumn,
} from "./getFormatColumnSelect";
import { Avatar } from "./Avatar";
import {
  HTML_COLUMN_ALLOWED_TAGS,
  type UserColumnFormat,
} from "@common/columnDisplayFormat.schema";
import { formatFileSize } from "src/utils/formatFileSize";
import { MarkdownColumn } from "./MarkdownColumn";
import { StopwatchColumn } from "./StopwatchColumn";

const tryParseNumber = (v) => {
  if (typeof v === "string" && v.trim() && Number.isFinite(+v)) {
    return +v;
  }
  return v;
};

export type ColumnFormat = UserColumnFormat | InternalColumnFormat;

const _ensureAITypesAreInSync = {} as Exclude<
  UserColumnFormat,
  { type: "NONE" | "UNIX Timestamp" }
> satisfies NonNullable<TableWindowInsertModel["columns"]>[number]["format"];
_ensureAITypesAreInSync;

type RenderDataContext = {
  column: RenderedColumn;
  table: DBSchemaTableWithOptions;
  barchartVals: RenderColumnProps["barchartVals"];
};

type ColumnRenderer = {
  type: ColumnFormat["type"];
  tsDataType: ValidatedColumnInfo["tsDataType"][] | undefined;
  match?: (table: DBSchemaTable, columnName: string) => boolean | undefined;
  render: (
    value: any,
    row: AnyObject,
    ctx: RenderDataContext,
    format: ColumnFormat,
    maxCellChars: number,
  ) => React.ReactNode;
};

type FormattedColRender<F extends ColumnFormat> = Pick<
  ColumnRenderer,
  "match"
> & {
  type: F["type"];
  tsDataType: ValidatedColumnInfo["tsDataType"][] | undefined;
  render: (
    value: any,
    row: AnyObject,
    ctx: RenderDataContext,
    format: F,
    maxCellChars: number,
  ) => any;
};

const removeQuotes = (value: string | number | null) => {
  const v = (value ?? "").toString();
  return (
      ["'", '"'].includes(v.at(0) ?? "") && ["'", '"'].includes(v.at(-1) ?? "")
    ) ?
      v.slice(1, -1)
    : v;
};

const HREFRender = (
  value: string | number | null,
  row: AnyObject,
  _ctx: RenderDataContext,
  format: Extract<ColumnFormat, { type: "URL" | "Email" | "Tel" }> | undefined,
) => {
  const urlColumn =
    format?.type === "URL" ? format.params?.urlColumn : undefined;
  const linkText = format?.type === "URL" ? format.params?.linkText : undefined;
  const url = removeQuotes(urlColumn ? row[urlColumn] : value);
  const text = removeQuotes(value);
  if ((urlColumn || linkText) && !url.trim()) return text;
  return (
    <a
      href={
        (format?.type === "Email" ? "mailto:"
        : format?.type === "Tel" ? "tel:"
        : "") + url
      }
      target="_blank"
      rel="noreferrer"
    >
      {linkText || text}
    </a>
  );
};

const metricPrefixOptions = {
  notation: "compact",
  compactDisplay: "short",
} as const;

const percentageFormatter = new Intl.NumberFormat(undefined, {
  style: "unit",
  unit: "percent",
});

const renderDiff: FormattedColRender<
  Extract<ColumnFormat, { type: "JSON Diff" | "Text Diff" }>
>["render"] = (value, row, { column }, { type, params }, maxCellChars) => {
  if (
    row[params.oldColumn] === undefined ||
    row[params.newColumn] === undefined
  ) {
    return (
      <RenderValue
        column={column.computedConfig ?? column.info}
        value={value}
        maxLength={maxCellChars}
      />
    );
  }
  return (
    <JSONDiffPopup
      language={type === "Text Diff" ? "plaintext" : "json"}
      oldValue={row[params.oldColumn]}
      newValue={row[params.newColumn]}
      changes={row[getJSONDiffDataKey(column.name)]}
    />
  );
};

const renderActions = (
  _value: unknown,
  row: AnyObject,
  { table, column }: RenderDataContext,
) => <ActionColumns column={column} row={row} table={table} />;

const AuditExecutionName = ({ row }: { row: AnyObject }) => {
  const prgl = React.useContext(PrglContext);
  return getAuditExecutionName(row, prgl?.methods);
};

/* Card titles and linked-record labels can contain text, but no nested controls. */
export const renderColumnLabel = (
  column: Omit<RenderedColumn, "label">,
  row: AnyObject,
) => {
  const format = getColumnFormat(column);
  const value =
    row[
      format?.type === "Mapped" ?
        getMappedValueColumn(column, format)
      : column.name
    ];
  if (format?.type === "Mapped" && value != null && typeof value !== "object") {
    const key = String(value);
    const { values, defaultIcon } = format.params;
    const display = Object.hasOwn(values, key) ? values[key] : undefined;
    const icon = display?.icon ?? defaultIcon;
    return (
      <span className="flex-row ai-center gap-p5">
        {icon && (
          <SvgIcon
            icon={icon}
            size={16}
            className={
              display?.color ? `btn-color-${display.color}` : undefined
            }
            style={{ color: "var(--color, currentColor)" }}
          />
        )}
        {display?.title ?? key}
      </span>
    );
  }
  if (
    format?.type === "Internal" &&
    format.params.component === "AuditExecutionName"
  ) {
    return <AuditExecutionName row={row} />;
  }
  return <RenderValue column={column.info ?? column} value={value} />;
};

export const DISPLAY_FORMATS = [
  {
    type: "Mapped",
    tsDataType: undefined,
    render: (_value, row, { column }) => renderColumnLabel(column, row),
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Mapped" }>>,
  {
    type: "Avatar",
    tsDataType: ["string"],
    render: (value, row, { column, table }, { params }) => (
      <Avatar
        value={value}
        row={row}
        column={column}
        table={table}
        params={params}
      />
    ),
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Avatar" }>>,
  {
    type: "ActionColumns",
    tsDataType: undefined,
    render: renderActions,
  } satisfies FormattedColRender<
    Extract<ColumnFormat, { type: "ActionColumns" }>
  >,
  {
    type: "Action",
    tsDataType: undefined,
    render: renderActions,
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Action" }>>,
  {
    type: "Internal",
    tsDataType: undefined,
    render: (value, row, context, { params }, maxCellChars) => {
      const { column, table } = context;
      if (params.component === "Alert") {
        return (
          <AlertFieldSummary
            field={params.field}
            value={value}
            maxLength={maxCellChars}
          />
        );
      }
      if (params.component === "ActionColumns") {
        return renderActions(value, row, context);
      }
      if (params.component === "FileAnnotation") {
        return (
          <FileAnnotationViewer
            value={row[params.dataKey]}
            fallbackValue={value}
            tableName={params.tableName}
            maxCellChars={maxCellChars}
          />
        );
      }

      if (params.component !== "File") return renderColumnLabel(column, row);
      const fileValue = row[params.dataKey];
      const joinedValue = Array.isArray(fileValue) ? fileValue[0] : fileValue;
      const joinedFile =
        isObject(joinedValue) ?
          (joinedValue as Pick<
            Partial<FilesTableRow>,
            keyof typeof FILE_TABLE_SELECT
          >)
        : undefined;
      const fileId = joinedFile?.id ?? value;
      if (typeof fileId !== "string" || !fileId) return null;
      return (
        <MediaViewer
          fileId={fileId}
          name={joinedFile?.original_name}
          content_type={joinedFile?.content_type}
          style={{ maxHeight: "100%" }}
          context={{ table, columnName: column.name, row }}
        />
      );
    },
  } satisfies FormattedColRender<InternalColumnFormat>,
  {
    type: "JSON Summary",
    tsDataType: ["any"],
    render: (value, row, { column, table, barchartVals }, { params }) => (
      <JSONSummary
        value={value}
        path={params.path}
        title={column.label ?? column.info?.label ?? column.name}
        buttonStyle={getColumnButtonColors(
          getColumnValueStyle({ column, table, row, barchartVals }),
        )}
      />
    ),
  } satisfies FormattedColRender<
    Extract<ColumnFormat, { type: "JSON Summary" }>
  >,
  {
    type: "JSON Diff",
    tsDataType: ["any"],
    render: renderDiff,
  },
  {
    type: "Text Diff",
    tsDataType: ["string"],
    render: renderDiff,
  },
  {
    type: "NONE",
    tsDataType: undefined,
    render: (v) => {
      return v;
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "NONE" }>>,
  {
    type: "Email",
    tsDataType: ["string"],
    render: HREFRender,
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Email" }>>,
  {
    type: "Tel",
    tsDataType: undefined,
    render: HREFRender,
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Tel" }>>,
  {
    type: "Metric Prefix",
    tsDataType: ["number", "string"],
    render: (rawValue: any) => {
      const v = tryParseNumber(rawValue);
      if (!Number.isFinite(v)) return rawValue;
      const formatter = new Intl.NumberFormat(undefined, metricPrefixOptions);
      return formatter.format(v); // 1.2K, 1.2M, 1.2B, etc
    },
  },
  {
    type: "Percentage",
    tsDataType: ["number", "string"],
    render: (rawValue) => {
      const value = tryParseNumber(rawValue);
      return Number.isFinite(value) ?
          percentageFormatter.format(value)
        : rawValue;
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Percentage" }>>,
  {
    type: "File size",
    tsDataType: ["number", "string"],
    render: (rawValue, _row, _ctx, { params }) => {
      const size = tryParseNumber(rawValue);
      if (!Number.isFinite(size) || size < 0) return rawValue;
      return formatFileSize(size, params?.sourceUnit);
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "File size" }>>,
  {
    type: "Media",
    tsDataType: ["string", "string[]"],
    render: (valueOrValues, row, ctx, f) => {
      const mediaFormat = f;
      const { contentType, titleColumn } = mediaFormat.params;
      const name = titleColumn ? row[titleColumn] : undefined;
      const isTableColumn = !ctx.column.computedConfig && !ctx.column.nested;
      const onRender = (v: string) => (
        <MediaViewer
          key={v}
          url={v}
          style={{ maxHeight: "100%" }}
          name={name}
          content_type={
            contentType?.mode === "Fixed" ? contentType.fixedContentType
            : (
              contentType?.mode === "From column" &&
              contentType.contentTypeColumnName
            ) ?
              row[contentType.contentTypeColumnName]
            : undefined
          }
          context={
            isTableColumn ?
              {
                table: ctx.table,
                columnName: ctx.column.name,
                row,
              }
            : undefined
          }
          // onPrevOrNext={!allowMediaSkip ? undefined : (increment) => {
          //   console.error("MUST HAVE A PARENT VIEWER MANAGING NEXT AND PREV URLS")
          //   const requestedRow = data?.[rowIndex + increment];
          //   return { url: requestedRow?.[c.name] };
          // }}
        />
      );
      if (Array.isArray(valueOrValues)) {
        return (
          <FlexRowWrap className="ai-start min-h-0">
            {valueOrValues.map((v) => onRender(v))}
          </FlexRowWrap>
        );
      }
      return onRender(valueOrValues);
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Media" }>>,
  {
    type: "URL",
    tsDataType: ["string"],
    match: (t, columnName) =>
      t.isFileTable && ["cloud_url", "signed_url"].includes(columnName),
    render: HREFRender,
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "URL" }>>,
  {
    type: "QR Code",
    tsDataType: ["string"],
    render: (v, r, { column }, p, maxCellChars) => {
      // Using "90px" because default max row height is 100px
      return v?.toString().trim().length ?
          <QRCodeImage url={v} size={90} variant="table-cell" />
        : <RenderValue
            column={column.computedConfig ?? column.info}
            value={v}
            maxLength={maxCellChars}
          />;
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "QR Code" }>>,
  {
    type: "Markdown",
    tsDataType: ["string"],
    render: (v) => {
      return <MarkdownColumn key={v} content={v ?? ""} />;
    },
  } satisfies FormattedColRender<
    Extract<ColumnFormat, { type: "Markdown" | "MarkdownPopup" }>
  >,
  {
    type: "MarkdownPopup",
    tsDataType: ["string"],
    render: (v) => {
      return <MarkdownWithPluginsPopupBtn content={v} />;
    },
  } satisfies FormattedColRender<
    Extract<ColumnFormat, { type: "Markdown" | "MarkdownPopup" }>
  >,
  {
    type: "HTML",
    tsDataType: ["string"],
    render: (value) => {
      return (
        <div
          className="HTMLColumn relative min-w-0 min-h-0"
          style={{
            contain: "layout paint style",
            overflow: "hidden",
            maxWidth: "100%",
          }}
          dangerouslySetInnerHTML={{
            __html: sanitizeHtml(typeof value === "string" ? value : "", {
              allowedTags: HTML_COLUMN_ALLOWED_TAGS,
              allowedAttributes: { "*": ["style"] },
              allowedStyles: { "*": HTML_COLUMN_ALLOWED_STYLES },
            }),
          }}
        />
      );
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "HTML" }>>,
  {
    type: "UNIX Timestamp",
    tsDataType: ["number", "string"],
    render: (v) => {
      if (v && (+v).toString() == v) {
        try {
          return (
            <RenderValue
              column={{ tsDataType: "string", udt_name: "timestamp" }}
              value={new Date().toISOString()}
            />
          );
        } catch (e) {
          console.error("Failed to render field as a unix timestamp");
        }
      }

      return v;
    },
  } satisfies FormattedColRender<
    Extract<ColumnFormat, { type: "UNIX Timestamp" }>
  >,
  {
    type: "Age",
    tsDataType: ["string", "number"],
    render: (value, row, context, { params }) => {
      if (value === null || value === undefined || value === "") return value;
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return value;
      const age = (
        <StyledInterval
          value={omitKeys(getAge(+date, Date.now(), true), ["milliseconds"])}
          mode={params?.variant ?? "short"}
          showAgo={params?.showAgo ?? false}
        />
      );
      return params?.showTimestamp ?
          <span className="flex-col">
            <time dateTime={date.toISOString()} title={date.toISOString()}>
              {dateAsYMD_Time(date)}
            </time>
            {age}
          </span>
        : age;
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Age" }>>,
  {
    type: "Stopwatch",
    tsDataType: undefined,
    render: (_value, row, _context, { params }) => (
      <StopwatchColumn
        startValue={row[params.startColumn]}
        endValue={row[params.endColumn]}
        showTenths={params.showTenths}
      />
    ),
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Stopwatch" }>>,
  {
    type: "Currency",
    tsDataType: ["number", "string"],
    render: (rawValue: any, row, c, { params }) => {
      const v = tryParseNumber(rawValue);

      try {
        const currencyCode =
          params.mode === "Fixed" ?
            params.currencyCode
          : row[params.currencyCodeField];
        if (!Number.isFinite(v) || !currencyCode) {
          return v;
        }
        const formatter = new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: currencyCode,
          ...(params.metricPrefix ? metricPrefixOptions : undefined),
        });
        return formatter.format(v); // $2,500.00
      } catch (error) {
        console.warn("Failed to render as currency:", { params, error });
      }

      return v;
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Currency" }>>,
  {
    type: "DoclingDocument",
    tsDataType: ["string"],
    render: (document) => <DoclingDocumentViewerPopupBtn document={document} />,
  } satisfies FormattedColRender<
    Extract<ColumnFormat, { type: "DoclingDocument" }>
  >,
  {
    type: "Logs",
    tsDataType: ["string", "string[]"],
    render: (rawValue, _row, { column }) => {
      const strValue = Array.isArray(rawValue) ? rawValue.join("\n") : rawValue;
      if (!strValue) {
        return null;
      }
      if (typeof strValue !== "string") {
        return <div>Invalid value log data type: {typeof strValue}</div>;
      }
      return (
        <MonacoLogsWithFullscreen
          logs={strValue}
          label={column.label ?? column.info?.label ?? column.name}
        />
      );
    },
  } satisfies FormattedColRender<Extract<ColumnFormat, { type: "Logs" }>>,
] as ColumnRenderer[];

export function getFormatOptions(
  colInfo?: Partial<Pick<ValidatedColumnInfo, "udt_name" | "tsDataType">>,
): ColumnRenderer[] {
  if (!colInfo) return [];

  return DISPLAY_FORMATS.filter(
    (renderer) =>
      renderer.type !== "Internal" &&
      renderer.type !== "Action" &&
      renderer.type !== "ActionColumns" &&
      (!renderer.tsDataType ||
        includes(renderer.tsDataType, colInfo.tsDataType)),
  );
}
