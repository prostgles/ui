import type { ColumnInfo, ParsedJoinPath } from "prostgles-types";

export const getReferenceJoinPath = (
  reference: NonNullable<ColumnInfo["references"]>[number],
): ParsedJoinPath => ({
  table: reference.ftable,
  on: [
    Object.fromEntries(
      reference.cols.map((column, index) => [column, reference.fcols[index]!]),
    ),
  ],
});
