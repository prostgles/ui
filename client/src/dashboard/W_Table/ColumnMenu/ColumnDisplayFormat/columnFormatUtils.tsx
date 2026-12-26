import type { TableWindowInsertModel } from "@common/DashboardTypes";
import type { InternalColumnFormat } from "@common/managedTableSchema";
import { HTML_COLUMN_ALLOWED_STYLES } from "@common/htmlColumnStyles";
import { SvgIcon } from "@components/SvgIcon";
import { ColorSwatch } from "@components/ColorSwatch";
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
  getKeys,
  includes,
  isObject,
  type AnyObject,
  type ValidatedColumnInfo,
} from "prostgles-types";
import React from "react";
import sanitizeHtml from "sanitize-html";
import { DoclingDocumentViewerPopupBtn } from "src/dashboard/AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/DoclingConvertedDocument/DoclingDocumentViewerPopupBtn";
import { PrglContext } from "@pages/ProjectConnection/PrglContextProvider";
import { getAuditExecutionName } from "../../../AuditTrail/getAuditExecutionName";
import { RenderValue } from "../../../SmartForm/SmartFormField/RenderValue";
import type { RenderColumnProps } from "../../RenderColumn/RenderColumn";
import {
  getColumnButtonColors,
  getColumnValueStyle,
} from "../../RenderColumn/StyledTableColumn";

import { FileAnnotationViewer } from "../../ManagedColumn/FileAnnotationViewer";
import { JobProgress } from "../../ManagedColumn/JobProgress";
import { JobTarget } from "../../ManagedColumn/JobTarget";
import { AlertFieldSummary } from "../../ManagedColumn/Alerts/AlertFieldSummary";
import { AlertRuleSummary } from "../../ManagedColumn/Alerts/AlertRuleSummary";
import { ActionColumns } from "./ActionColumns";
import { JSONDiffPopup } from "./JSONDiffPopup";
import { JSONSummary } from "./JSONSummary";
import {
  getJSONDiffDataKey,
  getMappedValueColumn,
} from "./getFormatColumnSelect";
import { Avatar } from "./Avatar";
import {
  HTML_COLUMN_ALLOWED_TAGS,
  URL_TEMPLATE_VALUE,
  type UserColumnFormat,
} from "@common/columnDisplayFormat.schema";
import { formatUnit, formatUnitRatio, isUnitValue } from "src/utils/formatUnit";
import { isNumericValue, type NumericValue } from "src/utils/isNumericValue";
import { AgeColumn } from "./AgeColumn";
import { MarkdownColumn } from "./MarkdownColumn";
import { StopwatchColumn } from "./StopwatchColumn";

export type ColumnFormat = UserColumnFormat | InternalColumnFormat;

const _ensureAITypesAreInSync = {} as Exclude<
  UserColumnFormat,
  { type: "NONE" | "UNIX Timestamp" }
> satisfies NonNullable<TableWindowInsertModel["columns"]>[number]["format"];
_ensureAITypesAreInSync;

type RenderDataContext = Pick<
  RenderColumnProps,
  "column" | "table" | "barchartVals"
>;

export type ColumnFormatRenderer<F extends ColumnFormat = ColumnFormat> = {
  isNumericFormat?: true;
  tsDataType: ValidatedColumnInfo["tsDataType"][] | undefined;
  /** The full renderer can produce interactive content. */
  isInteractive?: true;
  /** Non-interactive formats support drill-down unless they opt out. */
  supportsDrillDown?: false;
  /** Value shown inside a card title or record button, without nested controls. */
  renderInline?(
    value: unknown,
    row: AnyObject,
    ctx: Pick<RenderDataContext, "column">,
    format: F,
  ): JSX.Element | undefined;
  formatRatio?(
    value: unknown,
    total: NumericValue,
    format: F,
  ): string | undefined;
  render(
    value: any,
    row: AnyObject,
    ctx: RenderDataContext,
    format: F,
    maxCellChars: number,
  ): React.ReactNode;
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
  format: ColumnFormat,
) => {
  const { urlColumn, urlTemplate, linkText } =
    format.type === "URL" ? (format.params ?? {}) : {};
  const getText =
    urlTemplate ? (v: typeof value) => String(v ?? "") : removeQuotes;
  const url = getText(urlColumn ? row[urlColumn] : value);
  const text = getText(value);
  if ((urlColumn || urlTemplate || linkText) && !url.trim()) return text;
  const href =
    urlTemplate ?
      urlTemplate.replaceAll(URL_TEMPLATE_VALUE, encodeURIComponent(url))
    : format.type === "Email" ? `mailto:${url}`
    : format.type === "Tel" ? `tel:${url}`
    : url;
  return (
    <a href={href} target="_blank" rel="noreferrer">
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

const renderDiff: ColumnFormatRenderer<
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

type MappedFormat = Extract<ColumnFormat, { type: "Mapped" }>;

const renderMappedValue = (
  _value: unknown,
  row: AnyObject,
  { column }: Pick<RenderDataContext, "column">,
  format: MappedFormat,
) => {
  const value: unknown = row[getMappedValueColumn(column, format)];
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    typeof value !== "boolean" &&
    typeof value !== "bigint"
  ) {
    return <RenderValue column={column.info ?? column} value={value} />;
  }
  const key = String(value);
  const { values, defaultIcon } = format.params;
  const display = Object.hasOwn(values, key) ? values[key] : undefined;
  return (
    <MappedValue
      title={display?.title ?? key}
      icon={display?.icon ?? defaultIcon}
      color={display?.color}
    />
  );
};

export const MappedValue = ({
  title,
  icon,
  color,
}: MappedFormat["params"]["values"][string]) => {
  return (
    <span className="flex-row ai-center gap-p5">
      {icon && (
        <SvgIcon
          icon={icon}
          size={16}
          className={color ? `btn-color-${color}` : undefined}
          style={{ color: "var(--color, currentColor)" }}
        />
      )}
      {title}
    </span>
  );
};

const renderColor = (
  value: unknown,
  _row: AnyObject,
  { column }: Pick<RenderDataContext, "column">,
) =>
  typeof value === "string" && value ?
    <ColorSwatch color={value} />
  : <RenderValue column={column.info ?? column} value={value} />;

export const DISPLAY_FORMATS: {
  [Format in ColumnFormat as Format["type"]]: ColumnFormatRenderer<Format>;
} = {
  Mapped: {
    tsDataType: undefined,
    render: renderMappedValue,
    renderInline: renderMappedValue,
  },
  Color: {
    tsDataType: ["string"],
    render: renderColor,
    renderInline: renderColor,
  },
  Avatar: {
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
  },
  ActionColumns: {
    tsDataType: undefined,
    isInteractive: true,
    render: renderActions,
  },
  Action: {
    tsDataType: undefined,
    isInteractive: true,
    render: renderActions,
  },
  Internal: {
    tsDataType: undefined,
    isInteractive: true,
    renderInline: (_value, row, _ctx, { params }) =>
      params.component === "AuditExecutionName" ?
        <AuditExecutionName row={row} />
      : undefined,
    render: (value, row, context, { params }, maxCellChars) => {
      const { column, table } = context;
      if (params.component === "AlertRuleSummary") {
        return <AlertRuleSummary row={row} />;
      }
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

      if (params.component === "AuditExecutionName") {
        return <AuditExecutionName row={row} />;
      }
      if (params.component === "JobProgress") {
        return <JobProgress job={row} variant={params.variant} />;
      }
      if (params.component === "JobTarget") {
        return <JobTarget job={row} />;
      }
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
  },
  "JSON Summary": {
    tsDataType: ["any"],
    isInteractive: true,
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
  },
  "JSON Diff": {
    tsDataType: ["any"],
    isInteractive: true,
    render: renderDiff,
  },
  "Text Diff": {
    tsDataType: ["string"],
    isInteractive: true,
    render: renderDiff,
  },
  NONE: {
    tsDataType: undefined,
    render: (v) => {
      return v;
    },
  },
  Email: {
    tsDataType: ["string"],
    isInteractive: true,
    render: HREFRender,
  },
  Tel: {
    tsDataType: undefined,
    isInteractive: true,
    render: HREFRender,
  },
  "Metric Prefix": {
    isNumericFormat: true,
    tsDataType: ["number", "string"],
    render: (rawValue: any) => {
      if (!isNumericValue(rawValue)) return rawValue;
      const formatter = new Intl.NumberFormat(undefined, metricPrefixOptions);
      return formatter.format(rawValue);
    },
  },
  Percentage: {
    isNumericFormat: true,
    tsDataType: ["number", "string"],
    render: (value) =>
      isNumericValue(value) ? percentageFormatter.format(value) : value,
  },
  Unit: {
    isNumericFormat: true,
    tsDataType: ["number", "string"],
    formatRatio: (value, total, { params: { sourceUnit } }) =>
      isUnitValue(value, sourceUnit) && isUnitValue(total, sourceUnit) ?
        formatUnitRatio(Number(value), Number(total), sourceUnit)
      : undefined,
    render: (rawValue, _row, _ctx, { params: { sourceUnit } }) => {
      if (!isUnitValue(rawValue, sourceUnit)) return rawValue;
      return formatUnit(Number(rawValue), sourceUnit);
    },
  },
  Media: {
    tsDataType: ["string", "string[]"],
    isInteractive: true,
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
  },
  URL: {
    tsDataType: ["string"],
    isInteractive: true,
    render: HREFRender,
  },
  "QR Code": {
    tsDataType: ["string"],
    isInteractive: true,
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
  },
  Markdown: {
    tsDataType: ["string"],
    isInteractive: true,
    render: (v) => {
      return <MarkdownColumn key={v} content={v ?? ""} />;
    },
  },
  MarkdownPopup: {
    tsDataType: ["string"],
    isInteractive: true,
    render: (v) => {
      return <MarkdownWithPluginsPopupBtn content={v} />;
    },
  },
  HTML: {
    supportsDrillDown: false,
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
  },
  "UNIX Timestamp": {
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
  },
  Age: {
    tsDataType: ["string", "number"],
    render: (value, _row, _context, { params }) => {
      if (value === null || value === undefined || value === "") return value;
      const date = new Date(value);
      const timestamp = date.getTime();
      if (!Number.isFinite(timestamp)) {
        return value;
      }
      return <AgeColumn key={timestamp} date={date} params={params} />;
    },
  },
  Stopwatch: {
    supportsDrillDown: false,
    tsDataType: undefined,
    render: (_value, row, _context, { params }) => (
      <StopwatchColumn
        startValue={row[params.startColumn]}
        endValue={row[params.endColumn]}
        showTenths={params.showTenths}
      />
    ),
  },
  Currency: {
    isNumericFormat: true,
    tsDataType: ["number", "string"],
    render: (rawValue: any, row, c, { params }) => {
      try {
        const currencyCode =
          params.mode === "Fixed" ?
            params.currencyCode
          : row[params.currencyCodeField];
        if (!isNumericValue(rawValue) || !currencyCode) {
          return rawValue;
        }
        const formatter = new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: currencyCode,
          ...(params.metricPrefix ? metricPrefixOptions : undefined),
        });
        return formatter.format(rawValue);
      } catch (error) {
        console.warn("Failed to render as currency:", { params, error });
      }

      return rawValue;
    },
  },
  DoclingDocument: {
    tsDataType: ["string"],
    isInteractive: true,
    render: (document) => <DoclingDocumentViewerPopupBtn document={document} />,
  },
  Logs: {
    tsDataType: ["string", "string[]"],
    isInteractive: true,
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
  },
};

export const getFormatOptions = (
  colInfo?: Partial<Pick<ValidatedColumnInfo, "udt_name" | "tsDataType">>,
) => {
  if (!colInfo) return [];

  return getKeys(DISPLAY_FORMATS).filter((type) => {
    const { tsDataType } = DISPLAY_FORMATS[type];
    return (
      type !== "Internal" &&
      type !== "Action" &&
      type !== "ActionColumns" &&
      (!tsDataType || includes(tsDataType, colInfo.tsDataType))
    );
  });
};
