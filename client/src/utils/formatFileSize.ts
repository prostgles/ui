import { FILE_SIZE_UNITS, type FileSizeUnit } from "@common/DashboardTypes";
import { includes } from "prostgles-types";

export const formatFileSize = (
  value: number,
  sourceUnit: FileSizeUnit | undefined,
  precision = 2,
) => {
  if (value === 0) return sourceUnit ? "0 B" : "0 Byte";
  const usesBinaryUnits =
    sourceUnit !== "B" && includes(FILE_SIZE_UNITS.binary, sourceUnit);
  const units: readonly FileSizeUnit[] =
    usesBinaryUnits ? FILE_SIZE_UNITS.binary : FILE_SIZE_UNITS.decimal;
  /* Existing byte-only displays use powers of 1024 with KB/MB labels. */
  const base = usesBinaryUnits || !sourceUnit ? 1024 : 1000;
  let unitIndex = units.indexOf(sourceUnit ?? "B");
  while (value >= base && unitIndex < units.length - 1) {
    value /= base;
    unitIndex++;
  }
  while (value < 1 && unitIndex > 0) {
    value *= base;
    unitIndex--;
  }
  if (!sourceUnit) {
    return `${value.toFixed(unitIndex ? precision : 0)} ${unitIndex ? units[unitIndex] : "Bytes"}`;
  }
  return `${value.toLocaleString(undefined, { maximumFractionDigits: precision })} ${units[unitIndex]}`;
};
