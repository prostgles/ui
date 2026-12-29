import type { Deck, MapView, OrthographicView } from "deck.gl";
import { useCallback, useEffect, useRef } from "react";
import { createHiPPICanvas } from "src/dashboard/Charts/createHiPPICanvas";
import { clamp, isDefined } from "../../../utils/utils";
import type { LinkLine, Rectangle } from "../../Charts/CanvasChart";
import { drawShapes, type ShapeV2 } from "../../Charts/drawShapes/drawShapes";
import { getCssVariableValue } from "../../Charts/TimeChart/getCssVariableValue";
import type { ColumnColorMode } from "./ERDSchema";
// import { getInitialPlacement } from "./getInitialPlacement";
import { getInitialPlacement } from "./getInitialPlacementV2";
import type { SchemaShape, useSchemaShapes } from "./useSchemaShapes";
import { getShapesWithZoomedHeaders } from "./getShapesWithZoomedHeaders";
import { useDrawHiddenSvgForNativeTextSearch } from "./useDrawHiddenSvgForNativeTextSearch";

export const minScale = 0.1;
export const maxScale = 5;
const minPan = -2000;
const maxPan = 2000;

export const useDrawSchemaShapes = (
  props: Pick<
    ReturnType<typeof useSchemaShapes>,
    "shapesRef" | "shapesVersion" | "canAutoPosition" | "dbConf"
  > & {
    canvasRef: React.RefObject<HTMLCanvasElement>;
    svgRef: React.RefObject<SVGSVGElement>;
    columnColorMode: ColumnColorMode;
  },
) => {
  const {
    shapesRef,
    canvasRef,
    shapesVersion,
    columnColorMode,
    canAutoPosition,
    dbConf,
    svgRef,
  } = props;
  const positionRef = useRef({ x: 0, y: 0 });
  const scaleRef = useRef(1);
  const hoveredTableRef = useRef<Rectangle>();

  const animationRef = useRef<{
    progress: number;
    startedAt: number;
    duration: number;
    startPos?: [number, number];
  }>({ progress: 0, startedAt: 0, duration: 400 });

  const getShapes = useCallback(() => {
    if (animationRef.current.progress < 1 && shapesRef.current.length) {
      animationRef.current.startPos ??= shapesRef.current.find(
        (s) => s.type === "rectangle",
      )?.coords ?? [0, 0];
      animationRef.current.startedAt ||= Date.now();
      animationRef.current.progress = Math.min(
        1,
        (Date.now() - animationRef.current.startedAt) /
          animationRef.current.duration,
      );
      return shapesRef.current.map((s) =>
        s.type === "rectangle" ?
          {
            ...s,
            coords: interpolatePosition(
              animationRef.current.startPos!,
              s.coords,
              animationRef.current.progress,
            ),
          }
        : s,
      );
    }
    return shapesRef.current;
  }, [shapesRef]);

  const { drawShapesOnHiddenSvg } = useDrawHiddenSvgForNativeTextSearch(
    svgRef,
    canvasRef,
  );
  const onRenderShapes = useCallback(
    (hoveredRectangle?: Rectangle) => {
      hoveredTableRef.current = hoveredRectangle;
      const render = () => {
        if (!canvasRef.current) {
          return;
        }
        const ctx = canvasRef.current.getContext("2d");
        if (!ctx) {
          return;
        }
        const shapes = getShapes();
        const { width: w, height: h } =
          canvasRef.current.parentElement!.getBoundingClientRect();
        ctx.canvas.width = w;
        ctx.canvas.height = h;
        const canvas = canvasRef.current;
        createHiPPICanvas(canvas, w, h);

        let drawnShapes = shapes;
        if (hoveredRectangle) {
          const relatedShapes: SchemaShape[] = [];
          const otherShapes: SchemaShape[] = [];
          const hoveredRectangleLinks = shapes.filter(
            (s): s is LinkLine =>
              s.type === "linkline" &&
              [s.sourceId, s.targetId].includes(hoveredRectangle.id),
          );
          shapes.forEach((s) => {
            if (
              /** Needed to ensure rectangles without links are matched */
              s.id === hoveredRectangle.id ||
              (s.type === "rectangle" &&
                hoveredRectangleLinks.some((l) =>
                  [l.sourceId, l.targetId].includes(s.id),
                )) ||
              /** Is a link starting or ending from the hovered rectangle */
              (s.type === "linkline" &&
                [s.sourceId, s.targetId].includes(hoveredRectangle.id))
            ) {
              relatedShapes.push({
                ...s,
                strokeStyle:
                  columnColorMode !== "default" ?
                    s.strokeStyle
                  : getCssVariableValue("--active"),
              });
            } else {
              /**
               * Ensure the rectangles themselves are opaque
               * to prevent text bleed on overlapping rectangles
               * */
              otherShapes.push(
                s.type === "rectangle" ?
                  {
                    ...s,
                    children: s.children?.map((c) => ({
                      ...c,
                      opacity: 0.2,
                    })),
                  }
                : {
                    ...s,
                    opacity: 0.1,
                  },
              );
            }
          });
          drawnShapes = [...otherShapes, ...relatedShapes];
        }
        const scale = scaleRef.current;
        const translate = positionRef.current;
        drawnShapes = getShapesWithZoomedHeaders(drawnShapes, {
          scale,
          translate,
          width: w,
          height: h,
          hoveredRectangle,
        });
        drawShapes(drawnShapes as ShapeV2[], canvas, { scale, translate });
        const _drawn = {
          shapes: drawnShapes as ShapeV2[],
          scale3d: [scale, scale, 1] as [number, number, number],
          zoomScale: scale,
          translate,
        };
        canvas._drawn = _drawn;
        drawShapesOnHiddenSvg();
        if (shapes.length && animationRef.current.progress < 1) {
          requestAnimationFrame(() => onRenderShapes(hoveredTableRef.current));
        }
      };
      requestAnimationFrame(render);
    },
    [canvasRef, getShapes, columnColorMode, drawShapesOnHiddenSvg],
  );

  const previousDatabaseConfig = useRef(dbConf);
  useEffect(() => {
    if (dbConf && !previousDatabaseConfig.current) {
      const { table_schema_transform } = dbConf;
      if (table_schema_transform) {
        positionRef.current = table_schema_transform.translate;
        scaleRef.current = table_schema_transform.scale;
        onRenderShapes();
      }
    }
  }, [dbConf, onRenderShapes]);

  useEffect(() => {
    if (canAutoPosition) {
      shapesRef.current = getInitialPlacement(shapesRef.current.slice(0));
      /** Move links to end */
      shapesRef.current.sort((a, b) => a.type.localeCompare(b.type));
    }
    onRenderShapes();
  }, [shapesRef, onRenderShapes, shapesVersion, canAutoPosition]);

  const setScaleAndPosition = useCallback(
    ({
      scale,
      position,
    }: Partial<{
      scale: number;
      position: { x: number; y: number };
    }>) => {
      if (isDefined(scale)) {
        scaleRef.current = clamp(scale, minScale, maxScale);
      }
      if (isDefined(position)) {
        positionRef.current = {
          x: clamp(position.x, minPan, maxPan),
          y: clamp(position.y, minPan, maxPan),
        };
      }
      onRenderShapes(hoveredTableRef.current);
    },
    [onRenderShapes, positionRef, scaleRef],
  );

  return { onRenderShapes, positionRef, scaleRef, setScaleAndPosition };
};

const interpolatePosition = (
  [startX, startY]: [number, number],
  [endX, endY]: [number, number],
  progress: number,
) =>
  [
    startX + (endX - startX) * progress,
    startY + (endY - startY) * progress,
  ] satisfies [number, number];

declare global {
  interface HTMLCanvasElement {
    _drawn?: {
      shapes: ShapeV2[];
      scale3d: [number, number, number];
      zoomScale: number;
      translate: { x: number; y: number };
    };
    _deckgl?: Deck<OrthographicView[] | MapView[]>;
  }
}
