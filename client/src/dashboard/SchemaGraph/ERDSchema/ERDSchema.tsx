import { useAlert } from "@components/AlertProvider";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol } from "@components/Flex";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React, { useCallback, useMemo, useRef } from "react";
import {
  CASCADE_LEGEND,
  type useSchemaGraphControls,
} from "../SchemaGraphControls";
import { useCanvasPanZoom } from "./useCanvasPanZoom";
import { useDrawSchemaShapes } from "./useDrawSchemaShapes";
import { useSetPanShapes } from "./usePanShapes";
import { useSchemaShapes } from "./useSchemaShapes";
import { fromEntries, getEntries } from "@common/utils";
import Chip from "@components/Chip";

export type ColumnDisplayMode = "none" | "all" | "references";
export type ColumnColorMode =
  "schema" | "default" | "root" | "on-update" | "on-delete";
export type ERDSchemaProps = Pick<
  ReturnType<typeof useSchemaGraphControls>,
  | "displayMode"
  | "columnDisplayMode"
  | "columnColorMode"
  | "selectedTables"
  | "saveDiagram"
>;
export const ERDSchema = (props: ERDSchemaProps) => {
  const { displayMode, columnColorMode, saveDiagram } = props;
  const { theme } = usePrgl();
  const { addAlert } = useAlert();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const divRef = useRef<HTMLDivElement>(null);

  const { shapesRef, schemaInfo, shapesVersion, canAutoPosition, transform } =
    useSchemaShapes({ ...props, canvasRef });

  const { onRenderShapes, positionRef, scaleRef, setScaleAndPosition } =
    useDrawSchemaShapes({
      svgRef,
      shapesRef,
      canvasRef,
      shapesVersion,
      columnColorMode,
      canAutoPosition,
      transform,
    });

  const { handleWheel } = useCanvasPanZoom({
    canvasRef,
    onRenderShapes,
    positionRef,
    scaleRef,
    setScaleAndPosition,
  });

  const onPanEnded = useCallback(() => {
    if (!saveDiagram || !schemaInfo || displayMode !== "all") {
      return;
    }
    const positions = fromEntries(
      shapesRef.current
        .filter((shape) => shape.type === "rectangle")
        .map(({ coords: [x, y], data }) => [data.name, { x, y }]),
    );
    void saveDiagram({
      positions,
      transform: { scale: scaleRef.current, translate: positionRef.current },
    }).catch((error: unknown) => {
      addAlert({
        title: "Could not save diagram layout",
        children: <ErrorComponent error={error} />,
      });
    });
  }, [
    saveDiagram,
    schemaInfo,
    displayMode,
    positionRef,
    scaleRef,
    shapesRef,
    addAlert,
  ]);

  useSetPanShapes({
    setScaleAndPosition,
    positionRef,
    scaleRef,
    canvas: canvasRef.current,
    //@ts-ignore
    shapesRef,
    node: divRef.current,
    onRenderShapes,
    onPanEnded,
  });

  const legendItems = useMemo(() => {
    const { schemaColorMap } = schemaInfo || {};
    if (columnColorMode === "schema" && schemaColorMap) {
      return Array.from(schemaColorMap.entries()).map(([schema, color]) => ({
        label: schema,
        color,
      }));
    } else if (["on-delete", "on-update"].includes(columnColorMode)) {
      return getEntries(CASCADE_LEGEND).map(([label, { color, title }]) => ({
        label,
        color,
        title,
      }));
    }
  }, [columnColorMode, schemaInfo]);

  return (
    <FlexCol
      key={theme}
      ref={divRef}
      className="f-1 bg-color-1"
      style={{ overflow: "hidden" }}
    >
      <canvas ref={canvasRef} onWheel={handleWheel} className="f-1" />
      <svg
        ref={svgRef}
        className="text-search-svg absolute w-full h-full"
        style={{ pointerEvents: "none" }}
      />
      {legendItems && (
        <FlexCol
          className="p-1 rounded gap-p5"
          style={{
            position: "absolute",
            right: 0,
            top: 0,
            backdropFilter: "blur(2px)",
          }}
        >
          {" "}
          {legendItems.map(({ color, label }) => (
            <Chip key={label} style={{ color }} className="shadow">
              {label}
            </Chip>
          ))}
        </FlexCol>
      )}
    </FlexCol>
  );
};
