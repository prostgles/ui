import { getSerialisableError, type TableHandler } from "prostgles-types";

export const excludedTableCommands = new Set<string>([
  "count",
  "find",
  "findOne",
  "getColumns",
  "getInfo",
  "size",
] satisfies (keyof TableHandler)[]);

export const stringifyTestLog = (event: object) => {
  const seen = new WeakSet<object>();
  return JSON.stringify(event, (_key, value: unknown): unknown => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    if (typeof value !== "object" || value === null) {
      return value;
    }
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    if (value instanceof Map) {
      return Object.fromEntries(value);
    }
    if (value instanceof Error) {
      return getSerialisableError(value, true);
    }
    return value;
  });
};

export const getOversizedLogPreview = (
  text: string,
  originalBytes: number,
) => ({
  command: "oversizedEventOmitted",
  originalBytes,
  truncatedText: text.slice(0, 10_000),
});
