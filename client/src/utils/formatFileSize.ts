import { FILE_SIZE_UNITS, type FileSizeUnit } from "@common/DashboardTypes";
import { includes } from "prostgles-types";

export const formatFileSize = (
  value: number,
  sourceUnit: FileSizeUnit | undefined,
  precision = 2,
) => {
  if (value === 0) return sourceUnit ? "0 B" : "0 Byte";
  const size = getFileSizeParts(value, sourceUnit);
  if (!sourceUnit) {
    return size.unit === "B" ?
        `${size.amount.toFixed(0)} Bytes`
      : `${size.amount.toFixed(precision)} ${size.unit}`;
  }
  return `${size.amount.toLocaleString(undefined, { maximumFractionDigits: precision })} ${size.unit}`;
};

export const formatFileSizeRatio = (
  value: number,
  total: number,
  sourceUnit: FileSizeUnit | undefined,
) => {
  const totalSize = getFileSizeParts(total, sourceUnit);
  /* Compare in source units so conversion doesn't round 0.1 below the cutoff. */
  const leftSize =
    value > 0 && value * 10 < totalSize.sourceUnitsPerUnit ?
      getFileSizeParts(value, sourceUnit)
    : { amount: value / totalSize.sourceUnitsPerUnit, unit: totalSize.unit };
  const leftUnit = leftSize.unit === totalSize.unit ? "" : leftSize.unit;
  return `${ratioNumberFormat.format(leftSize.amount)}${leftUnit}/${ratioNumberFormat.format(totalSize.amount)}${totalSize.unit}`;
};

const ratioNumberFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
});

const getFileSizeParts = (
  value: number,
  sourceUnit: FileSizeUnit | undefined,
) => {
  const usesBinaryUnits =
    sourceUnit !== "B" && includes(FILE_SIZE_UNITS.binary, sourceUnit);
  const units: readonly FileSizeUnit[] =
    usesBinaryUnits ? FILE_SIZE_UNITS.binary : FILE_SIZE_UNITS.decimal;
  /* Existing byte-only displays use powers of 1024 with KB/MB labels. */
  const base = usesBinaryUnits || !sourceUnit ? 1024 : 1000;
  const sourceIndex = units.indexOf(sourceUnit ?? "B");
  let unitIndex = sourceIndex;
  while (value >= base && unitIndex < units.length - 1) {
    value /= base;
    unitIndex++;
  }
  while (value < 1 && unitIndex > 0) {
    value *= base;
    unitIndex--;
  }
  return {
    amount: value,
    unit: units[unitIndex]!,
    sourceUnitsPerUnit: base ** (unitIndex - sourceIndex),
  };
};
