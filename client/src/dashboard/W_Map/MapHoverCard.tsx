import { sliceText } from "@common/utils";
import React from "react";
import { usePromise } from "prostgles-client";
import ErrorComponent from "@components/ErrorComponent";
import Loading from "@components/Loader/Loading";
import type W_Map from "./W_Map";
import type { GeoJSONFeature } from "../Map/DeckGLMap";
import { getMapHoverData } from "./onMapHover";
import { SmartCard } from "../SmartCard/SmartCard";
import { SmartCardColumn } from "../SmartCard/SmartCardColumn";
import { inlineCardLabelStyle } from "../SmartCard/getSectionedCardColumns";
import type { W_MapProps } from "./W_Map";
import type { MapHoverData } from "./onMapHover";
import "./MapHoverCard.css";

export const MapHoverCard = ({
  prgl,
  data,
}: Pick<W_MapProps, "prgl"> & { data: MapHoverData }) =>
  "card" in data ?
    <SmartCard
      {...prgl}
      {...data.card}
      defaultData={data.row}
      fullData={{ rows: [data.row], index: 0 }}
      cardMode="summary"
      variant="col"
      className="ai-stretch"
      contentClassname="MapHoverFields"
      showViewEditBtn={false}
      flat={false}
      style={{ boxShadow: "none", border: 0 }}
    />
  : <div className="MapHoverFields gap-p5 p-p5">
      {data.fields.map(([name, value], index) => (
        <SmartCardColumn
          key={index}
          labelText={name}
          style={inlineCardLabelStyle}
          labelTitle={undefined}
          info={undefined}
          valueNode={sliceText(
            typeof value === "string" ? value : JSON.stringify(value),
            80,
          )}
          renderMode="value"
        />
      ))}
    </div>;

export const SelectedMapFeatureCard = ({
  map,
  properties,
}: {
  map: W_Map;
  properties: Extract<GeoJSONFeature["properties"], { type: "table" }>;
}) => {
  const result = usePromise(async () => {
    try {
      return { data: await getMapHoverData(map, properties) };
    } catch (error) {
      return { error };
    }
  }, [map, properties]);
  if (!result) return <Loading />;
  if ("error" in result) return <ErrorComponent error={result.error} />;
  return result.data ?
      <MapHoverCard prgl={map.props.prgl} data={result.data} />
    : "No matching record";
};
