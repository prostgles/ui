import { getProperty, sliceText } from "@common/utils";
import type { LocalMedia } from "@components/FileInput/FileInput";
import { ShorterText } from "@components/ShorterText";
import type { ValidatedColumnInfo } from "prostgles-types";
import { _PG_date, _PG_numbers, includes, isObject } from "prostgles-types";
import React from "react";
import { dateAsYMD, dateAsYMD_Time } from "../../Charts";
import { getPGIntervalAsText } from "../../W_SQL/customRenderers";
import { RenderJson } from "./RenderValue/RenderJson";

type P = {
  column:
    | (Pick<ValidatedColumnInfo, "udt_name" | "tsDataType" | "file"> & {
        name?: string;
        label?: React.ReactNode;
        info?: Pick<ValidatedColumnInfo, "label">;
      })
    | undefined;
  columnLabel?: string;
  value: any;
  /**
   * Defaults to true
   */
  showTitle?: boolean;
  maxLength?: number;
  maximumFractionDigits?: number;
  getValues?: () => any[];
  style?: React.CSSProperties;
};
export const renderNull = (
  v: any,
  style: React.CSSProperties | undefined,
  showTitle: boolean,
) => {
  if ([null, undefined].includes(v)) {
    return (
      <i
        style={style}
        className="text-2 text-ellipsis noselect"
        title={showTitle ? "NULL" : undefined}
      >
        NULL
      </i>
    );
  }

  return null;
};

export const RenderValue = ({
  column: c,
  columnLabel = (typeof c?.label === "string" && c.label) ||
    c?.info?.label ||
    c?.name,
  value,
  showTitle = true,
  maxLength,
  style,
  maximumFractionDigits,
  getValues,
}: P): JSX.Element => {
  const nullRender = renderNull(value, style, showTitle);
  if (nullRender) return nullRender;
  const getSliced = (v: string | null | undefined, _maxLength?: number) => {
    const nullRender = renderNull(v, style, showTitle);
    if (nullRender) return nullRender;
    if (maxLength) return sliceText(v?.toString(), _maxLength ?? maxLength);

    return v;
  };

  if (c?.file && isObject(value)) {
    const media = value as LocalMedia;
    return <div>{media.original_name}</div>;
  }

  if (c?.udt_name === "uuid" && value) {
    return <ShorterText style={style} value={value} column={c} />;
  }

  const { udt_name, tsDataType } = c ?? {};
  if (
    udt_name &&
    includes(_PG_numbers, udt_name) &&
    value !== undefined &&
    value !== null
  ) {
    const getValue = () => {
      if (tsDataType !== "number" && udt_name === "int8") {
        return BigInt(value).toLocaleString();
      }
      const num = Number(value);
      if (!Number.isFinite(num)) return String(value);
      const isFloat =
        udt_name === "float4" ||
        udt_name === "float8" ||
        udt_name === "numeric";
      if (!isFloat) {
        return num.toLocaleString();
      }

      const maxDecimalsFromValues = getValues?.()
        .map((v) => {
          if (v === null || v === undefined) return 0;
          const num = +v;
          if (isNaN(num)) return 0;
          return countDecimals(num);
        })
        .reduce((a, b) => Math.max(a, b), 0);
      const actualDecimals = countDecimals(num);
      const autoMax =
        num > -1 && num < 1 ?
          Math.min(actualDecimals + 1, 6)
        : Math.min(actualDecimals, 2);

      const maxFraction = Math.min(
        6,
        Math.max(0, maxDecimalsFromValues || autoMax),
      );

      if (maximumFractionDigits !== undefined) {
        return num.toLocaleString(undefined, {
          minimumFractionDigits: Math.min(maxFraction, maximumFractionDigits),
          maximumFractionDigits: Math.min(maxFraction, maximumFractionDigits),
        });
      }

      return num.toLocaleString(undefined, {
        minimumFractionDigits: 0,
        maximumFractionDigits: maxFraction,
      });
    };

    return (
      <NumericCellValue
        title={showTitle ? getNumericCellTitle(columnLabel, value) : undefined}
        maxLength={maxLength}
        style={{ color: getColumnDataColor(c), ...style }}
      >
        {getValue()}
      </NumericCellValue>
    );
  }
  if (c?.udt_name === "interval") {
    return <>{getPGIntervalAsText(value)}</>;
  }

  if (value && ["geography", "geometry"].includes(c?.udt_name ?? "")) {
    if (typeof value === "object" && !Array.isArray(value)) {
      return <>{getSliced(JSON.stringify(value))}</>;
    }
    return <ShorterText style={style} value={value} column={c} />;
  }

  if (value && _PG_date.some((v) => v === c?.udt_name)) {
    let val = value;

    if (c?.udt_name !== "timestamp") {
      try {
        const date = new Date(value);

        val =
          c?.udt_name === "date" ?
            dateAsYMD(date)
          : dateAsYMD_Time(date) +
            "." +
            date.getMilliseconds().toString().padStart(3, "0");
      } catch (e) {
        console.error(e);
      }
    }

    return (
      <span style={{ color: getColumnDataColor(c), ...style }}>{val}</span>
    );
  }

  if (value && (c?.udt_name.startsWith("json") || isObject(value))) {
    return (
      <span style={style}>
        <RenderJson value={value} maxLength={maxLength} />
      </span>
    );
  }

  if (typeof value === "boolean") {
    return (
      <span
        style={{
          color: getColumnDataColor({
            ...c,
            tsDataType: "boolean",
            udt_name: "bool",
          }),
          ...style,
        }}
      >
        {value.toString()}
      </span>
    );
  }
  if (typeof value === "string") {
    if (value === "")
      return (
        <i
          style={style}
          className="text-2 noselect"
          title={showTitle ? "&quot;&quot;" : undefined}
        >
          Empty String
        </i>
      );
    return <>{getSliced(value)}</>;
  }

  if (Array.isArray(value)) {
    return (
      <div className="flex-row-wrap gap-p25">
        {value.map((v, i) => (
          <span key={i} className="chip gray font-14" style={style}>
            {getSliced(v)}
          </span>
        ))}
      </div>
    );
  }

  return <>{getSliced(value)}</>;
};

export const getNumericCellTitle = (
  columnLabel: string | undefined,
  value: unknown,
) => (columnLabel ? `${columnLabel}\n${String(value)}` : String(value));

export const NumericCellValue = ({
  children,
  title,
  maxLength,
  style,
}: {
  children: string;
  title: string | undefined;
  maxLength: number | undefined;
  style?: React.CSSProperties;
}) => (
  <span title={title} style={{ textAlign: "right", ...style }}>
    {maxLength ? sliceText(children, maxLength) : children}
  </span>
);

const countDecimals = (num: number) => {
  if (Math.floor(num.valueOf()) === num.valueOf()) return 0;
  return num.toString().split(".")[1]?.length || 0;
};

export const getColumnDataColor = (
  c?: Pick<Partial<ValidatedColumnInfo>, "udt_name" | "tsDataType" | "is_pkey">,
  fallBackColor?: string,
) => {
  if (c?.udt_name === "uuid" || c?.is_pkey) {
    return "var(--color-uuid)";
  }

  if (c?.udt_name === "geography" || c?.udt_name === "geometry") {
    return "var(--color-geo)";
  }

  if (
    c?.udt_name === "json" ||
    c?.udt_name === "jsonb" ||
    c?.tsDataType === "any"
  ) {
    return "var(--color-json)";
  }

  if (_PG_date.some((v) => v === c?.udt_name)) {
    return "var(--color-date)";
  }

  if (c && includes(_PG_numbers, c.udt_name)) {
    return "var(--color-number)";
  }

  const TS_COL_TYPE_TO_COLOR = {
    number: "var(--color-number)",
    boolean: "var(--color-boolean)",
  } as const;

  return (
    (c?.tsDataType ?
      getProperty(TS_COL_TYPE_TO_COLOR, c.tsDataType)
    : undefined) ?? fallBackColor
  );
};
