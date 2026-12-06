import type { BarchartStyle } from "@common/ColumnConfig/columnStyleTypes";
import { FlexCol, FlexRow } from "@components/Flex";
import { FormFieldDebounced } from "@components/FormField/FormFieldDebounced";
import { Select } from "@components/Select/Select";
import { getKeys, type ValidatedColumnInfo } from "prostgles-types";
import React from "react";
import { isNumericColumn } from "../../../W_SQL/getSQLResultTableColumns";

type Props = {
  range: BarchartStyle["range"];
  columns: ValidatedColumnInfo[];
  onChange: (range: BarchartStyle["range"]) => void;
};

const defaultRange = { min: 0, max: 100 } satisfies NonNullable<Props["range"]>;

export const BarchartRangeControls = ({ range, columns, onChange }: Props) => {
  const boundOptions = [
    { key: null, label: "Number" },
    ...columns
      .filter((column) => column.select && isNumericColumn(column))
      .map((column) => ({
        key: column.name,
        label: column.label || column.name,
      })),
  ];
  return (
    <FlexCol className="gap-p5">
      <Select
        label="Range"
        options={["Auto", "Custom"] as const}
        value={range ? "Custom" : "Auto"}
        onChange={(mode) =>
          onChange(mode === "Custom" ? defaultRange : undefined)
        }
      />
      {range &&
        getKeys(defaultRange).map((key) => {
          const bound = range[key];
          const label = key === "min" ? "Minimum" : "Maximum";
          return (
            <FlexRow key={key} className="gap-p5">
              <Select
                label={label}
                fullOptions={boundOptions}
                value={typeof bound === "number" ? null : bound.column}
                onChange={(column) =>
                  onChange({
                    ...range,
                    [key]: column === null ? defaultRange[key] : { column },
                  })
                }
              />
              {typeof bound === "number" && (
                <FormFieldDebounced
                  label={label + " value"}
                  type="number"
                  inputProps={{ step: "any" }}
                  value={bound}
                  onChange={(value) => {
                    const number = Number(value);
                    if (String(value).trim() && Number.isFinite(number))
                      onChange({ ...range, [key]: number });
                  }}
                />
              )}
            </FlexRow>
          );
        })}
    </FlexCol>
  );
};
