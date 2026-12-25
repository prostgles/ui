import { mdiPlus } from "@mdi/js";
import { isDefined } from "prostgles-types";
import React, { useMemo, useState } from "react";
import { Select } from "@components/Select/Select";
import type { MapLayerManagerProps } from "./DataLayerManager/DataLayerManager";
import { FlexRow } from "@components/Flex";
import PopupMenu from "@components/PopupMenu";
import Btn from "@components/Btn";
import { MapOSMQuery } from "../W_Map/controls/MapOSMQuery";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { SvgIcon } from "@components/SvgIcon";
import type { Extent } from "@common/ColumnConfig/mapConstants";

export const defaultWorldExtent: Extent = [-180, -90, 180, 90];

export const AddChartLayer = (props: MapLayerManagerProps) => {
  const { type, w } = props;
  const isMap = type === "map";
  let osmBbox = "";
  const { dbs, tables } = usePrgl();
  if (w.type === "map") {
    const [b, a, b1, a1] = w.options.extent ?? defaultWorldExtent;
    osmBbox = [a, b, a1, b1].join(",");
  }
  const [_, setError] = useState();
  const chartTables = useMemo(() => {
    return tables
      .flatMap((t) => {
        const chartCols = t.columns.filter((c) =>
          c.udt_name.startsWith(isMap ? "geo" : "timestamp"),
        );
        if (chartCols.length) {
          return chartCols.map((c) => ({
            key: `${t.name}.${c.name}`,
            tableName: t.name,
            tableLabel: t.label || t.name,
            column: c.name,
            columnLabel: c.label || c.name,
            icon: t.icon,
          }));
        }
        return undefined;
      })
      .filter(isDefined)
      .sort(
        (a, b) =>
          a.tableLabel.localeCompare(b.tableLabel) ||
          a.columnLabel.localeCompare(b.columnLabel),
      );
  }, [tables, isMap]);

  return (
    <FlexRow className="AddChartLayer">
      <Select
        data-command="ChartLayerManager.AddChartLayer.addLayer"
        btnProps={{
          iconPath: mdiPlus,
          color: "action",
          variant: "filled",
          children: "Add layer",
        }}
        fullOptions={chartTables.map((t) => ({
          key: t.key,
          label: t.tableLabel,
          subLabel: t.columnLabel,
          leftContent: (
            <SvgIcon className="text-1" icon={t.icon || "Table"} size={20} />
          ),
        }))}
        onChange={async (key) => {
          const chartTableFromKey = chartTables.find((gt) => gt.key === key);
          if (!chartTableFromKey) return;
          const colorArr = [100, 20, 57];

          await dbs.links
            .insert({
              w1_id: w.id,
              w2_id: w.id,
              workspace_id: w.workspace_id,
              options: {
                type,
                dataSource: {
                  type: "local-table",
                  localTableName: chartTableFromKey.tableName,
                },
                ...(type === "map" &&
                  chartTableFromKey.icon && {
                    mapIcons: {
                      type: "fixed",
                      iconPath: chartTableFromKey.icon,
                      display: "icon",
                    },
                  }),
                columns: [
                  {
                    name: chartTableFromKey.column,
                    colorArr,
                  },
                ],
              },
              user_id: undefined as unknown as string,
            })
            .catch((e) => {
              console.error(e);
              setError(() => {
                throw new Error(e);
              });
            });
        }}
      />
      {type === "map" && (
        <PopupMenu
          title="Add OSM Layer"
          contentClassName="p-1"
          data-command="ChartLayerManager.AddChartLayer.addOSMLayer"
          button={
            <Btn iconPath={mdiPlus} variant="faded" color="action">
              Add OSM Layer
            </Btn>
          }
          onClickClose={false}
        >
          {osmBbox && (
            <MapOSMQuery
              {...props}
              bbox={osmBbox}
              onData={(_, osmLayerQuery) => {
                void dbs.links.insert({
                  w1_id: w.id,
                  w2_id: w.id,
                  workspace_id: w.workspace_id,
                  options: {
                    type,
                    columns: [],
                    dataSource: { type: "osm", osmLayerQuery },
                  },
                  user_id: undefined as unknown as string,
                });
              }}
            />
          )}
        </PopupMenu>
      )}
    </FlexRow>
  );
};
