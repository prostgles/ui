import { getEntries } from "@common/utils";
import Chip from "@components/Chip";
import { FlexRowWrap } from "@components/Flex";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React from "react";
import type { DatabaseAccessPermission } from "./DatabaseAccessEditor";

type TablePermissions = Extract<
  DatabaseAccessPermission,
  { mode: "custom" }
>["tablePermissions"];

export const CustomTableAccessSummary = ({
  tablePermissions,
}: {
  tablePermissions: TablePermissions;
}) => {
  const { tables } = usePrgl();
  const labelsByName = new Map(tables.map(({ name, label }) => [name, label]));
  const sortedTables = Object.entries(tablePermissions)
    .map(([name, rules]) => ({ label: labelsByName.get(name) || name, rules }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const chips = getEntries(ruleColorsByPriority).flatMap(([rule, color]) => {
    const labels = sortedTables
      .filter(({ rules }) => rules[rule])
      .map(({ label }) => label);
    if (!labels.length) return [];

    const tableLabels = labels.join(", ");
    return (
      <Chip
        key={rule}
        className="max-w-full ws-nowrap"
        style={{ fontSize: "0.75rem", padding: "0 6px" }}
        color={color}
        value={tableLabels}
        title={`${rule.toUpperCase()}: ${tableLabels}`}
      />
    );
  });
  if (!chips.length) return null;
  return <FlexRowWrap className="max-w-full gap-p5 mt-p5">{chips}</FlexRowWrap>;
};

const ruleColorsByPriority = {
  delete: "red",
  update: "orange",
  insert: "green",
  select: "blue",
} satisfies Record<
  keyof TablePermissions[string],
  React.ComponentProps<typeof Chip>["color"]
>;
