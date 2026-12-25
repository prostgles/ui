import { UNIT_SCALES, type SourceUnit } from "@common/DashboardTypes";
import { includes } from "prostgles-types";
import { isNumericValue, type NumericValue } from "./isNumericValue";

export const formatUnit = (
  value: number,
  sourceUnit: SourceUnit,
  precision = 2,
) => {
  const { amount, unit } = getUnitParts(value, sourceUnit);
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: precision })} ${unit}`;
};

export const isUnitValue = (
  value: unknown,
  sourceUnit: SourceUnit,
): value is NumericValue =>
  isNumericValue(value) &&
  (Number(value) >= 0 || getUnitScale(sourceUnit).signed);

export const formatUnitRatio = (
  value: number,
  total: number,
  sourceUnit: SourceUnit,
) => {
  const totalParts = getUnitParts(total, sourceUnit);
  /* Compare in source units so conversion doesn't round 0.1 below the cutoff. */
  const valueParts =
    value !== 0 && Math.abs(value) * 10 < totalParts.sourceUnitsPerUnit ?
      getUnitParts(value, sourceUnit)
    : { amount: value / totalParts.sourceUnitsPerUnit, unit: totalParts.unit };
  const valueUnit = valueParts.unit === totalParts.unit ? "" : valueParts.unit;
  return `${ratioNumberFormat.format(valueParts.amount)}${valueUnit}/${ratioNumberFormat.format(totalParts.amount)}${totalParts.unit}`;
};

const ratioNumberFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
});

/* B belongs to both byte scales. An explicit B source uses the decimal scale. */
const getUnitScale = (sourceUnit: SourceUnit) =>
  UNIT_SCALES.find(({ units }) => includes(units, sourceUnit))!;

const getUnitParts = (value: number, sourceUnit: SourceUnit) => {
  const { base, units } = getUnitScale(sourceUnit);
  const sourceIndex = units.findIndex((unit) => unit === sourceUnit);
  let unitIndex = sourceIndex;
  while (Math.abs(value) >= base && unitIndex < units.length - 1) {
    value /= base;
    unitIndex++;
  }
  while (Math.abs(value) < 1 && unitIndex > 0) {
    value *= base;
    unitIndex--;
  }
  return {
    amount: value,
    unit: units[unitIndex]!,
    sourceUnitsPerUnit: base ** (unitIndex - sourceIndex),
  };
};
