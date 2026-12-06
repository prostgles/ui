/** PostgreSQL sends bigint and numeric values as strings to preserve precision. */
export type NumericValue = number | `${number}`;

export const isNumericValue = (value: unknown): value is NumericValue =>
  (typeof value === "number" || (typeof value === "string" && !!value.trim())) &&
  Number.isFinite(Number(value));
