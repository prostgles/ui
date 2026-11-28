import Btn from "@components/Btn";
import ButtonGroup from "@components/ButtonGroup";
import Chip from "@components/Chip";
import { FlexCol, FlexRow } from "@components/Flex";
import FormField from "@components/FormField/FormField";
import { InfoRow } from "@components/InfoRow";
import { Label } from "@components/Label";
import PopupMenu from "@components/PopupMenu";
import { mdiDelete, mdiMap, mdiPlus, mdiSearchWeb } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type { SyncDataItem } from "prostgles-client/dist/SyncedTable/SyncedTable";
import { isEqual } from "prostgles-types";
import React, { useCallback, useState } from "react";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import {
  DEFAULT_PNG_TILE_URLS,
  DEFAULT_VECTOR_TILE_URLS,
} from "../../Map/mapUtils";
import SmartTable from "../../SmartTable";
import { MAP_PROJECTIONS } from "../W_MapMenu";
import { SegmentedToggle } from "@components/SegmentedToggle";

type P = {
  w: SyncDataItem<Required<WindowData<"map">>, { handlesOnData: true }>;
  className?: string;
  asPopup?: boolean;
};
export const MapBasemapOptions = ({ w, className, asPopup }: P) => {
  const prgl = usePrgl();
  const { tables } = prgl;
  const mediaTable = tables.find((t) => t.isFileTable);
  const [localOptions, setLocalOptions] = useState(w.options);
  const [newTileUrl, setNewTileUrl] = useState("");
  const {
    tileURLs,
    projection = "mercator",
    basemapImage,
    tileAttribution,
    tileSize,
    basemapZoomOffset,
  } = asPopup ? localOptions : w.options;
  const tileURLsOrDefaults =
    tileURLs?.length ? tileURLs : DEFAULT_PNG_TILE_URLS;
  const updateOptions = useCallback(
    (options: Partial<(typeof w)["options"]>) => {
      setLocalOptions({ ...localOptions, ...options });
      if (asPopup) return;
      void w.$update({ options }, { deepMerge: true });
    },
    [w, localOptions, asPopup],
  );
  const setBaseImageURL = useCallback(
    (url: string) => {
      const setBounds = (height = 100, width = 100) => {
        updateOptions({ basemapImage: { url, bounds: [0, 0, width, height] } });
      };

      try {
        const img = new Image();
        img.onload = function () {
          const height = img.height;
          const width = img.width;
          setBounds(height, width);
        };
        img.onerror = (e) => {
          console.error(e);
          setBounds();
        };
        img.src = url;
      } catch (e) {
        setBounds();
        console.error(e);
      }
    },
    [updateOptions],
  );

  const content = (
    <FlexCol
      className={className}
      data-command={!asPopup ? "MapBasemapOptions" : undefined}
    >
      <ButtonGroup
        data-command="MapBasemapOptions.Projection"
        label={{ label: "Projection", variant: "header" }}
        options={MAP_PROJECTIONS}
        value={projection}
        onChange={(projection) => {
          updateOptions({ projection });
        }}
      />
      {projection !== "mercator" ?
        <>
          <FormField
            type="text"
            label="Basemap Image URL"
            autoComplete="off"
            value={basemapImage?.url}
            onChange={setBaseImageURL}
            rightIcons={
              mediaTable && (
                <PopupMenu
                  button={
                    <Btn
                      iconPath={mdiSearchWeb}
                      title="From data"
                      size={"small"}
                    />
                  }
                  render={(pClose) => {
                    return (
                      <SmartTable
                        title="Click row to select"
                        db={prgl.db}
                        sql={prgl.sql}
                        tableName={mediaTable.name}
                        tables={tables}
                        methods={prgl.methods}
                        filter={[
                          {
                            fieldName: "content_type",
                            type: "$ilike",
                            value: "%image%",
                            minimised: true,
                          },
                        ]}
                        onClickRow={(row) => {
                          if (row) {
                            setBaseImageURL(row.url);
                            pClose();
                          }
                        }}
                      />
                    );
                  }}
                />
              )
            }
          />
        </>
      : <>
          <FormField
            type="text"
            label="Attribution"
            autoComplete="off"
            value={tileAttribution?.title}
            onChange={(title) => {
              updateOptions({
                tileAttribution: {
                  url: "",
                  ...tileAttribution,
                  title,
                },
              });
            }}
          />
          <FormField
            type="url"
            label="Attribution URL"
            autoComplete="off"
            value={tileAttribution?.url}
            onChange={(url) => {
              updateOptions({
                tileAttribution: {
                  title: "",
                  ...tileAttribution,
                  url,
                },
              });
            }}
          />
          <FlexRow>
            <Label label="Tile URLs" variant="header" />
            <SegmentedToggle
              options={{
                Raster: { iconPath: "Image", title: "Raster" },
                Vector: { iconPath: "Svg", title: "Vector" },
              }}
              value={
                (
                  tileURLsOrDefaults.some((url) =>
                    DEFAULT_VECTOR_TILE_URLS.includes(url),
                  )
                ) ?
                  "Vector"
                : "Raster"
              }
              onChange={(tileType) => {
                updateOptions({
                  tileURLs:
                    tileType === "Raster" ?
                      DEFAULT_PNG_TILE_URLS
                    : DEFAULT_VECTOR_TILE_URLS,
                });
              }}
            />
          </FlexRow>
          {tileURLsOrDefaults.map((tileUrl, i) => (
            <div key={i} className="flex-row ai-center py-p5 o-auto">
              <Btn
                iconPath={mdiDelete}
                color="danger"
                onClick={() => {
                  updateOptions({
                    tileURLs: tileURLsOrDefaults.filter((t) => t !== tileUrl),
                  });
                }}
              />
              <Chip variant="naked" value={tileUrl} />
            </div>
          ))}
          <InfoRow color="info">Delete all tiles to restore default</InfoRow>
          <FormField
            label={"New tile URL"}
            type="text"
            asTextArea={true}
            value={newTileUrl}
            onChange={setNewTileUrl}
            rightContentAlwaysShow={true}
            rightIcons={
              <Btn
                title="Add new tile url"
                color="action"
                iconPath={mdiPlus}
                onClick={() => {
                  const urls = Array.from(
                    new Set(
                      [...tileURLsOrDefaults, newTileUrl]
                        .map((url) => url.trim())
                        .filter(Boolean),
                    ),
                  );
                  updateOptions({ tileURLs: urls });
                }}
              />
            }
          />
          <FormField
            label="Tile size"
            value={tileSize || 256}
            options={[16, 32, 64, 128, 256, 512, 1024]}
            onChange={(tileSize) => {
              updateOptions({ tileSize });
            }}
          />
          <InfoRow color="info">
            Retina placeholders supported in tile URL: {"{r}"}, {"{dpr}"},{" "}
            {"{ratio}"}, {"{scale}"}
          </InfoRow>

          <FormField
            label="Tile zoom offset"
            value={basemapZoomOffset ?? 0}
            options={[-2, -1, 0, 1, 2]}
            onChange={(basemapZoomOffset) => {
              updateOptions({ basemapZoomOffset });
            }}
          />
        </>
      }
    </FlexCol>
  );

  if (!asPopup) {
    return content;
  }

  return (
    <PopupMenu
      title="Basemap config"
      className={className}
      clickCatchStyle={{ opacity: 0.5 }}
      onClickClose={false}
      positioning="center"
      contentClassName="p-1"
      data-command="MapBasemapOptions"
      button={
        <Btn iconPath={mdiMap} color="action" variant="faded">
          Basemap config
        </Btn>
      }
      footerButtons={[
        {
          label: "Cancel",
          onClickClose: true,
        },
        {
          label: "Update",
          variant: "filled",
          color: "action",
          disabledInfo:
            isEqual(w.options, localOptions) ? "Nothing to update" : undefined,
          onClickPromise: async () => {
            await w.$update({ options: localOptions }, { deepMerge: true });
          },
        },
      ]}
    >
      {content}
    </PopupMenu>
  );
};
