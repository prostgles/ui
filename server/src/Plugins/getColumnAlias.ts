import type { TableOptions } from "@common/managedTableSchema";

export type ManagedColumnConfig = NonNullable<
  NonNullable<TableOptions["columns"]>[string]
>;

export const getColumnAlias = <Row>({
  label,
  ...source
}: Pick<
  NonNullable<ManagedColumnConfig["computedConfig"]>,
  "tsDataType" | "udt_name"
> & {
  column: keyof Row & string;
  label: string;
}): ManagedColumnConfig => ({
  label,
  computedConfig: {
    ...source,
    funcDef: { key: "$column", label, subLabel: "" },
  },
});
