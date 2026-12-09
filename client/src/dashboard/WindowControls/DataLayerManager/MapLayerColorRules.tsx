import {
  COLOR_PALETTE,
  getPaletteRGBColor,
} from "@common/ColumnConfig/COLOR_PALETTE";
import Btn from "@components/Btn";
import { FlexCol, FlexRow } from "@components/Flex";
import FormField from "@components/FormField/FormField";
import { Select } from "@components/Select/Select";
import { mdiClose, mdiPlus } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { usePromise } from "prostgles-client";
import React, { useState } from "react";
import type {
  DBSchemaTableWJoins,
  MapLinkOptions,
} from "../../Dashboard/dashboardUtils";
import { ColorPicker } from "../../W_Table/ColumnMenu/ColorPicker";
import { isGeoCol } from "../../W_Table/TableMenu/getChartCols";
import { toMapColorRuleValue } from "../../W_Map/fetchData/getMapData";
import { getLinkColor } from "../../W_Map/fetchData/getMapLayerQueries";
import { getSQLMapSource } from "../../W_Map/fetchData/getSQLMapData";
import type { LayerSQL, LayerTable } from "../../W_Map/W_Map";

type ConditionalMode = Extract<
  MapLinkOptions["mapColorMode"],
  { type: "conditional" }
>;
type ColorRule = ConditionalMode["conditions"][number];

export const MapLayerColorRules = ({
  layer,
  table,
  conditionalMode,
  onApply,
}: {
  layer: LayerSQL | LayerTable;
  table: DBSchemaTableWJoins | undefined;
  conditionalMode: ConditionalMode | undefined;
  onApply: (mode: ConditionalMode | undefined) => void;
}) => {
  const { sql } = usePrgl();
  const sqlColumns = usePromise(async () => {
    if (layer.type !== "sql" || !sql) return [];
    const { columns } = await getSQLMapSource(layer, sql);
    return columns.filter(
      (column, index) =>
        columns.findIndex(({ name }) => name === column.name) === index,
    );
  }, [layer, sql]);
  const columns = (
    table?.columns.filter(({ select }) => select) ??
    sqlColumns ??
    []
  ).filter(
    (column) =>
      !isGeoCol(column) &&
      ["string", "number", "boolean"].includes(column.tsDataType),
  );
  const [columnName, setColumnName] = useState(conditionalMode?.columnName);
  const [conditions, setConditions] = useState(
    conditionalMode?.conditions ?? [],
  );
  const updateRule = (index: number, rule: ColorRule) =>
    setConditions((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? rule : item)),
    );

  if (!columns.length && !conditionalMode) return null;
  return (
    <FlexCol className="gap-p5" style={{ flexBasis: "100%" }}>
      <Select
        label="Color by value"
        size="small"
        value={columnName}
        emptyLabel="Single color"
        optional={true}
        fullOptions={[
          { key: undefined, label: "Single color" },
          ...columns.map(({ name, udt_name }) => ({
            key: name,
            subLabel: udt_name,
          })),
        ]}
        onChange={(name) => {
          if (name === columnName) return;
          setColumnName(name);
          setConditions(
            name === conditionalMode?.columnName ?
              (conditionalMode?.conditions ?? [])
            : [],
          );
        }}
      />
      {columnName &&
        conditions.map((condition, index) => {
          const value = toMapColorRuleValue(condition.value);
          return (
            <FlexRow key={index} className="ai-center gap-p5">
              <FormField
                type="text"
                label="Match value"
                nullable={true}
                rawValue={value}
                value={value}
                onChange={(newValue) =>
                  updateRule(index, { ...condition, value: newValue })
                }
              />
              <ColorPicker
                title="Rule color"
                btnProps={{ title: "Rule color" }}
                palette={COLOR_PALETTE}
                required={true}
                value={getLinkColor(condition.colorArr).colorStr}
                onChange={(_, __, colorArr) =>
                  updateRule(index, { ...condition, colorArr })
                }
              />
              <Btn
                title="Remove rule"
                iconPath={mdiClose}
                onClick={() =>
                  setConditions((current) =>
                    current.filter((_, ruleIndex) => ruleIndex !== index),
                  )
                }
              />
            </FlexRow>
          );
        })}
      {(columnName || conditionalMode) && (
        <FlexRow className="gap-p5">
          {columnName && (
            <Btn
              iconPath={mdiPlus}
              onClick={() =>
                setConditions((current) => [
                  ...current,
                  {
                    value: "",
                    colorArr: getPaletteRGBColor(
                      current.length % COLOR_PALETTE.length,
                    ),
                  },
                ])
              }
            >
              Add rule
            </Btn>
          )}
          <Btn
            color="action"
            variant="filled"
            disabledInfo={
              columnName && !conditions.length ? "Add a rule first" : undefined
            }
            onClick={() =>
              onApply(
                columnName ?
                  { type: "conditional", columnName, conditions }
                : undefined,
              )
            }
          >
            Apply colors
          </Btn>
        </FlexRow>
      )}
    </FlexCol>
  );
};
