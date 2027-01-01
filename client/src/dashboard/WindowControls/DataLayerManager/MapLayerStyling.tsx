import { COLOR_PALETTE } from "@common/ColumnConfig/COLOR_PALETTE";
import { FlexRowWrap } from "@components/Flex";
import { IconPalette } from "@components/IconPalette/IconPalette";
import PopupMenu from "@components/PopupMenu";
import { Select } from "@components/Select/Select";
import React, { useMemo } from "react";
import type {
  DBSchemaTableWJoins,
  MapLinkOptions,
} from "../../Dashboard/dashboardUtils";
import { ColorCircle, ColorPicker } from "../../W_Table/ColumnMenu/ColorPicker";
import { getLinkColor } from "../../W_Map/fetchData/getMapLayerQueries";
import type { LayerQuery } from "../../W_Map/W_Map";
import type { LayerColorPickerProps } from "./LayerColorPicker";
import type { ChartLinkOptions } from "./DataLayer";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { isDefined } from "@common/filterUtils";
import { MapLayerColorRules } from "./MapLayerColorRules";

type P = Pick<LayerColorPickerProps, "column" | "title" | "btnProps"> & {
  linkOptions: MapLinkOptions;
  layer: LayerQuery;
  table: DBSchemaTableWJoins | undefined;
  onChange: (newOptions: ChartLinkOptions) => void;
};
export const MapLayerStyling = ({
  linkOptions,
  onChange,
  column,
  layer,
  table,
  title,
  btnProps,
}: P) => {
  const { tables } = usePrgl();
  const { dataSource, mapColorMode } = linkOptions;

  const suggestedIcons = useMemo(() => {
    if (!table) return [];
    const joinPathTables = new Set([table]);
    if (dataSource?.type === "table" && dataSource.joinPath) {
      dataSource.joinPath.forEach((jp) => {
        const nextTable = tables.find((t) => t.name === jp.table);
        if (nextTable) {
          joinPathTables.add(nextTable);
        }
      });
    }
    return Array.from(joinPathTables)
      .map((t) =>
        t.icon ?
          {
            label: t.label || t.name,
            icon: t.icon,
          }
        : undefined,
      )
      .filter(isDefined);
  }, [dataSource, table, tables]);

  const fallbackColor = getLinkColor(
    mapColorMode?.type === "fixed" ?
      mapColorMode.colorArr
    : linkOptions.columns.find((c) => c.name === column)?.colorArr,
  );
  const conditionalMode =
    mapColorMode?.type === "conditional" ? mapColorMode : undefined;
  const swatchColor =
    conditionalMode?.conditions[0]?.colorArr ??
    (mapColorMode?.type === "scale" ?
      mapColorMode.minColorArr
    : fallbackColor.colorArr);
  return (
    <PopupMenu
      title={title}
      button={
        <ColorCircle
          title="Layer styling"
          color={getLinkColor(swatchColor).colorStr}
        />
      }
      render={(close) => (
        <FlexRowWrap>
          <ColorPicker
            palette={COLOR_PALETTE}
            style={{ flex: "none" }}
            label={{
              label: conditionalMode ? "Fallback color" : "Layer color",
              variant: "normal",
              className: "mb-p5",
            }}
            title={title}
            required={true}
            className="w-fit m-p5 text-2"
            value={fallbackColor.colorStr}
            btnProps={btnProps}
            onChange={(__, _, colorArr) => {
              onChange({
                ...linkOptions,
                mapColorMode: conditionalMode ?? {
                  type: "fixed",
                  colorArr,
                },
                columns: linkOptions.columns.map((c) => ({
                  ...c,
                  colorArr: c.name === column ? colorArr : c.colorArr,
                })),
              });
            }}
          />
          <IconPalette
            label={{ label: "Icon", variant: "normal", className: "mb-p5" }}
            iconName={
              linkOptions.mapIcons?.type === "fixed" ?
                linkOptions.mapIcons.iconPath
              : undefined
            }
            suggestedIcons={suggestedIcons}
            onChange={(iconPath) => {
              onChange({
                ...linkOptions,
                mapIcons:
                  !iconPath ? undefined : (
                    {
                      type: "fixed",
                      iconPath,
                    }
                  ),
              });
            }}
          />
          {linkOptions.mapIcons && (
            <Select
              label={"Display"}
              fullOptions={[{ key: "Circle and Icon" }, { key: "Icon" }]}
              value={
                linkOptions.mapIcons.display === "icon" ?
                  "Icon"
                : "Circle and Icon"
              }
              size="small"
              onChange={(v) => {
                onChange({
                  ...linkOptions,
                  mapIcons: {
                    ...linkOptions.mapIcons!,
                    display: v === "Icon" ? "icon" : "icon+circle",
                  },
                });
              }}
            />
          )}
          {table && (
            <Select
              label={"Labels"}
              size="small"
              value={linkOptions.mapShowText?.columnName}
              fullOptions={table.columns.map((c) => ({
                key: c.name,
                label: c.label || c.name,
                subLabel: c.data_type,
                disabledInfo:
                  (
                    ![
                      "text",
                      "int4",
                      "int8",
                      "date",
                      "timestamp",
                      "varchar",
                      "name",
                    ].includes(c.udt_name)
                  ) ?
                    "Only text columns can be used for labels"
                  : undefined,
              }))}
              optional={true}
              onChange={(columnName) => {
                onChange({
                  ...linkOptions,
                  mapShowText:
                    columnName ?
                      {
                        columnName,
                      }
                    : undefined,
                });
              }}
            />
          )}
          {layer.type !== "osm" && (
            <MapLayerColorRules
              layer={layer}
              table={table}
              conditionalMode={conditionalMode}
              onApply={(newColorMode) => {
                const columns =
                  mapColorMode?.type === "fixed" ?
                    linkOptions.columns.map((columnStyle) => ({
                      ...columnStyle,
                      colorArr: mapColorMode.colorArr,
                    }))
                  : linkOptions.columns;
                onChange({
                  ...linkOptions,
                  columns,
                  mapColorMode: newColorMode,
                });
                close();
              }}
            />
          )}
        </FlexRowWrap>
      )}
    />
  );
};
