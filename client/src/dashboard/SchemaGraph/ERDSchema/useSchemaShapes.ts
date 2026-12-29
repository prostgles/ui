import { useEffect, useRef, useState } from "react";
import { isDefined } from "../../../utils/utils";
import type {
  ChartedText,
  Image,
  LinkLine,
  Rectangle,
} from "../../Charts/CanvasChart";
import { measureText } from "../../Charts/TimeChart/measureText";
import { getCssVariableValue } from "../../Charts/TimeChart/getCssVariableValue";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import type { ERDSchemaProps } from "./ERDSchema";
import { useFetchSchemaForDiagram } from "./useFetchSchemaForDiagram";
import { CASCADE_LEGEND } from "../SchemaGraphControls";
import { isEmpty, type ValidatedColumnInfo } from "prostgles-types";
import { getOverviewFont, headerFontSize } from "./getShapesWithZoomedHeaders";

type SchemaTextData = {
  width: number;
  overview?: { widthPerEm: number; maxFontSize: number; fillStyle: string };
};
export type SchemaShape =
  Rectangle<DBSchemaTableWJoins, SchemaTextData | undefined> | LinkLine;

export const useSchemaShapes = (
  props: ERDSchemaProps & {
    canvasRef: React.RefObject<HTMLCanvasElement>;
  },
) => {
  const {
    canvasRef,
    displayMode,
    columnDisplayMode,
    columnColorMode,
    selectedTables,
  } = props;
  const shapesRef = useRef<SchemaShape[]>([]);
  const [shapesVersion, setShapesVersion] = useState(0);
  const { schemaInfo, dbConfId, dbConf } = useFetchSchemaForDiagram(props);

  useEffect(() => {
    if (!schemaInfo || !dbConf) return;
    const { fkeys, tablesWithPositions } = schemaInfo;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) {
      return;
    }
    const COL_SPACING = 30;
    const ICON_SIZE = 30;
    const COL_ICON_SIZE = 20;
    const PADDING = 10;
    const defaultTextColor = getCssVariableValue("--text-0");

    /* Use the same columns for the references filter and the link endpoints. */
    const referencedColumns = new Set(
      fkeys.flatMap(({ columnPairs }) =>
        columnPairs.flatMap(({ source, target }) => [source, target]),
      ),
    );
    const columnYOffsets = new Map<ValidatedColumnInfo, number>();
    const nodeShapes = tablesWithPositions
      .filter((t) => {
        if (displayMode === "all") return true;
        if (displayMode === "custom") {
          return !selectedTables || selectedTables.has(t.name);
        }
        if (displayMode === "relations") {
          return t.references.length || t.referencedBy.length;
        }
        return !t.references.length && !t.referencedBy.length;
      })
      .map((table, i) => {
        const offset = 50 * i;
        const x = table.position?.x ?? offset;
        const y = table.position?.y ?? offset;

        const getMeasuredChartedText = (
          node: ChartedText,
        ): ChartedText<SchemaTextData> => ({
          ...node,
          data: { width: measureText(node, ctx, false).width },
        });

        const icon: Image | undefined = table.iconImage && {
          id: `${table.name}-icon`,
          type: "image",
          coords: [PADDING / 2, PADDING / 2],
          w: ICON_SIZE,
          h: ICON_SIZE,
          image: table.iconImage,
        };
        const headerColor =
          columnColorMode === "root" || columnColorMode === "schema" ?
            (table.rootColor ?? defaultTextColor)
          : defaultTextColor;
        const header = getMeasuredChartedText({
          id: table.name + "-header",
          type: "text",
          text: table.label,
          coords: [
            !icon ? PADDING : icon.coords[0] + icon.w + PADDING / 2,
            COL_SPACING,
          ],
          font: `bold ${headerFontSize}px Courier`,
          fillStyle: headerColor,
        });

        const columns = table.columns.filter(
          (c) =>
            columnDisplayMode === "all" ||
            (columnDisplayMode === "references" && referencedColumns.has(c)),
        );
        let hasColIcon = false;
        const colsAndDataTypes = columns.map((c, i) => {
          const colYOffset = COL_SPACING * (i + 2);
          columnYOffsets.set(c, colYOffset + PADDING - COL_SPACING / 2);

          let textFillStyle = defaultTextColor;
          if (
            (columnColorMode === "root" || columnColorMode === "schema") &&
            c.references?.length
          ) {
            textFillStyle =
              getRootTable(c.references, tablesWithPositions)?.rootColor ??
              textFillStyle;
          }
          const colName = getMeasuredChartedText({
            id: `${table.name}-${c.name}-col`,
            type: "text",
            coords: [PADDING, colYOffset],
            text: c.name,
            fillStyle: textFillStyle,
            font: "18px sans-serif",
          });

          const colDatatype = getMeasuredChartedText({
            id: `${table.name}-${c.name}-col-datatype`,
            type: "text",
            coords: [PADDING * 2 + colName.data.width, colYOffset],
            text: c.udt_name,
            fillStyle: getCssVariableValue("--text-2"),
            font: "16px sans-serif",
          });

          const { fkey, nullable, pkey, unique } =
            schemaInfo.columnConstraintIcons;
          const colIconImage =
            c.is_pkey ? pkey
            : c.references?.length ? fkey
            : c.is_nullable ? nullable
            : (
              table.uniqueColumnGroups?.some(
                (ug) => ug.length === 1 && ug.includes(c.name),
              )
            ) ?
              unique
            : undefined;

          const colIcon =
            colIconImage &&
            ({
              id: `${table.name}-${c.name}-col-icon`,
              type: "image",
              coords: [PADDING * 2 + colName.data.width, colYOffset],
              image: colIconImage,
              h: COL_ICON_SIZE,
              w: COL_ICON_SIZE,
            } satisfies Image);
          hasColIcon = hasColIcon || !!colIcon;
          return [colName, colDatatype, colIcon] as const;
        });

        const widestColContent = colsAndDataTypes.reduce(
          (acc, [col, colDataType]) => {
            return Math.max(
              acc,
              col.data.width +
                colDataType.data.width +
                (hasColIcon ? COL_ICON_SIZE : 0) +
                3 * PADDING,
            );
          },
          0,
        );
        const rectangleContentWidth = Math.max(
          header.data.width + header.coords[0] - PADDING,
          widestColContent,
        );

        /* Measure once against the original table width so zoom never changes layout. */
        const availableWidth = rectangleContentWidth + PADDING - header.coords[0];
        const { data: overview } = getMeasuredChartedText({
          ...header,
          font: getOverviewFont(COL_SPACING),
        });
        const widthPerEm = overview.width / COL_SPACING;
        header.data.overview = {
          widthPerEm,
          maxFontSize: Math.min(COL_SPACING, availableWidth / widthPerEm),
          fillStyle: `color-mix(in srgb, ${headerColor} 55%, ${defaultTextColor})`,
        };

        const cols = colsAndDataTypes.flatMap(([colName]) => colName);
        const colsDataTypes = colsAndDataTypes.flatMap(
          ([colName, colDatatype]) => ({
            ...colDatatype,
            coords: [
              rectangleContentWidth - colDatatype.data.width - 2 * PADDING,
              colName.coords[1],
            ] satisfies [number, number],
          }),
        );
        const colsIcons = colsAndDataTypes
          .flatMap(
            ([colName, , colIcon]) =>
              colIcon && {
                ...colIcon,
                coords: [
                  rectangleContentWidth - colIcon.w + PADDING,
                  colName.coords[1] - colIcon.h + 4,
                ] satisfies [number, number],
              },
          )
          .filter(isDefined);

        const box: Rectangle<typeof table, SchemaTextData | undefined> = {
          id: table.oid,
          type: "rectangle",
          coords: [x - PADDING, y - COL_SPACING - PADDING],
          w: rectangleContentWidth + 2 * PADDING,
          h: (cols.length + 1) * COL_SPACING + 2 * PADDING,
          fillStyle: getCssVariableValue("--bg-color-0"),
          strokeStyle: getCssVariableValue("--b-color-0"),
          lineWidth: 1,
          borderRadius: 12,
          children: [
            icon,
            header,
            ...cols,
            ...colsDataTypes,
            ...colsIcons,
          ].filter(isDefined),
          data: { ...table, columns },
          // elevation: 10,
        };

        return box;
      })
      .filter(isDefined);

    const headerY = PADDING + COL_SPACING / 2;
    const getColumnY = (column: ValidatedColumnInfo | undefined) =>
      (column && columnYOffsets.get(column)) ?? headerY;

    const linkShapes: LinkLine[] = fkeys
      .map((fkCons, index) => {
        const tbl = nodeShapes.find((n) => n.id === fkCons.table_oid);
        const ftbl = nodeShapes.find((n) => n.id === fkCons.ftable_oid);
        if (!tbl || !ftbl) {
          if (displayMode !== "leaf" && displayMode !== "custom") {
            console.warn("link not found", fkCons);
          }
          return undefined;
        }
        const { columnPairs } = fkCons;
        const isOneToOne = tbl.data.uniqueColumnGroups?.some(
          (group) =>
            group.length === columnPairs.length &&
            columnPairs.every(
              ({ target }) => target && group.includes(target.name),
            ),
        );
        const yOffsets =
          columnDisplayMode === "none" ?
            [{ source: headerY, target: headerY }]
          : columnPairs.map(({ source, target }) => ({
              source: getColumnY(source),
              target: getColumnY(target),
            }));

        return {
          id: `${tbl.id}-link-${ftbl.id}-${index}`,
          type: "linkline",
          sourceId: ftbl.id,
          targetId: tbl.id,
          yOffsets,
          junction: tbl === ftbl ? undefined : getLinkJunction(yOffsets),
          cardinality: isOneToOne ? "one-to-one" : "one-to-many",
          lineWidth: 3,
          strokeStyle:
            columnColorMode === "root" || columnColorMode === "schema" ?
              (ftbl.data.rootColor ?? getCssVariableValue("--text-2"))
            : columnColorMode === "on-delete" ?
              CASCADE_LEGEND[fkCons.on_delete_action ?? "NO ACTION"].color
            : columnColorMode === "on-update" ?
              CASCADE_LEGEND[fkCons.on_update_action ?? "NO ACTION"].color
            : getCssVariableValue("--text-2"),
        } satisfies LinkLine;
      })
      .filter(isDefined);

    separateSharedJunctions(linkShapes);
    const shapes = [...linkShapes, ...nodeShapes];
    shapesRef.current = shapes;
    setShapesVersion((v) => v + 1);
  }, [
    canvasRef,
    schemaInfo,
    displayMode,
    columnDisplayMode,
    columnColorMode,
    dbConf,
    selectedTables,
  ]);

  return {
    shapesRef,
    schemaInfo,
    shapesVersion,
    dbConfId,
    dbConf,
    canAutoPosition: dbConf && isEmpty(dbConf.table_schema_positions),
  };
};

const getLinkJunction = (pairs: LinkLine["yOffsets"]): LinkLine["junction"] => {
  /* Crossed mappings need individual curves to preserve column order. */
  if (
    pairs.length < 2 ||
    pairs.some(({ source, target }) =>
      pairs.some((pair) => pair.source < source && pair.target > target),
    )
  ) {
    return;
  }
  const midpoint = (rows: number[]) =>
    (Math.min(...rows) + Math.max(...rows)) / 2;
  return {
    source: midpoint(pairs.map((pair) => pair.source)),
    target: midpoint(pairs.map((pair) => pair.target)),
  };
};

const separateSharedJunctions = (links: LinkLine[]) => {
  /* Individual curves stay on their rows. Move only the shared part of a composite key. */
  const directRows = new Set<string>();
  const junctions = links.flatMap(
    ({ sourceId, targetId, junction, yOffsets, lineWidth }) => {
      const rowKey = ({ source, target }: LinkLine["yOffsets"][number]) =>
        JSON.stringify([sourceId, targetId, source, target]);
      if (junction) {
        return [{ key: rowKey(junction), junction, lineWidth }];
      }
      yOffsets.forEach((pair) => directRows.add(rowKey(pair)));
      return [];
    },
  );
  for (const [key, group] of Map.groupBy(junctions, (item) => item.key)) {
    const reserveCenter = directRows.has(key);
    const center =
      reserveCenter ? Math.floor(group.length / 2) : (group.length - 1) / 2;
    group.forEach(({ junction, lineWidth }, index) => {
      const slot = index - center;
      const offset =
        (reserveCenter && slot >= 0 ? slot + 1 : slot) * lineWidth * 4;
      junction.source += offset;
      junction.target += offset;
    });
  }
};

const getRootTable = <T extends DBSchemaTableWJoins>(
  references: ValidatedColumnInfo["references"],
  tables: T[],
  visitedColumns = new Set<ValidatedColumnInfo>(),
): T | undefined => {
  const nextReferences: ValidatedColumnInfo["references"] = [];
  for (const ref of references ?? []) {
    const table = tables.find((t) => t.name === ref.ftable);
    if (!table) {
      continue;
    }
    const referencedColumns = table.columns.filter(({ name }) =>
      ref.fcols.includes(name),
    );
    if (
      referencedColumns.some(({ is_pkey }) => is_pkey) ||
      referencedColumns.every(
        (c) =>
          !c.references &&
          table.uniqueColumnGroups?.some((cg) => cg.includes(c.name)),
      )
    ) {
      return table;
    }
    for (const column of referencedColumns) {
      if (column.references && !visitedColumns.has(column)) {
        visitedColumns.add(column);
        nextReferences.push(...column.references);
      }
    }
  }
  for (const reference of nextReferences) {
    const result = getRootTable([reference], tables, visitedColumns);
    if (result) {
      return result;
    }
  }
};
