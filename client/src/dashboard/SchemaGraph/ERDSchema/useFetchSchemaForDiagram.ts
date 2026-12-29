import { fetchNamedSVG } from "@components/SvgIcon";
import { usePromise } from "prostgles-client";
import type { ValidatedColumnInfo } from "prostgles-types";
import { getCssVariableValue } from "../../Charts/TimeChart/getCssVariableValue";
import {
  PG_OBJECT_QUERIES,
  type PGConstraint,
} from "../../SQLEditor/SQLCompletion/getPGObjects";
import { COLOR_PALETTE } from "@common/ColumnConfig/COLOR_PALETTE";
import type { ERDSchemaProps } from "./ERDSchema";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";

export const useFetchSchemaForDiagram = (
  props: ERDSchemaProps & {
    canvasRef: React.RefObject<HTMLCanvasElement>;
  },
) => {
  const { columnColorMode, columnDisplayMode, displayMode } = props;
  const { connectionId, dbs, sql, tables: dbTables } = usePrgl();
  const { data: dbConf } = dbs.database_configs.useFindOne(
    {
      $existsJoined: {
        connections: {
          id: connectionId,
        },
      },
    },
    {},
    { deps: [columnDisplayMode, displayMode, columnColorMode] },
  );

  const schemaInfo = usePromise(async () => {
    if (!dbConf) return;
    const tables = dbTables;
    type FkeyConstraint = Pick<
      PGConstraint,
      "table_oid" | "ftable_oid" | "on_delete_action" | "on_update_action"
    > & {
      columnPairs: {
        source: ValidatedColumnInfo | undefined;
        target: ValidatedColumnInfo | undefined;
      }[];
    };
    const fkeys: FkeyConstraint[] = [];
    /* Resolve both columns at the same constraint index, even for partial schemas. */
    if (sql) {
      const constraints = (await sql(
        PG_OBJECT_QUERIES.constraints.sql,
        {},
        { returnType: "rows" },
      )) as (typeof PG_OBJECT_QUERIES.constraints.type)[];
      const columnsByTable = new Map(tables.map((t) => [t.oid, t.columns]));
      for (const constraint of constraints) {
        const { contype, table_oid, ftable_oid, conkey, confkey } = constraint;
        if (contype !== "f" || !ftable_oid || !conkey || !confkey) {
          continue;
        }
        const source = columnsByTable.get(ftable_oid);
        const target = columnsByTable.get(table_oid);
        fkeys.push({
          ...constraint,
          columnPairs: conkey.map((key, index) => ({
            source: source?.find((c) => c.ordinal_position === confkey[index]),
            target: target?.find((c) => c.ordinal_position === key),
          })),
        });
      }
    } else {
      /* Each participating column carries the same reference. */
      const seen = new Set<string>();
      for (const { oid, columns } of tables) {
        for (const column of columns) {
          for (const { ftable, fcols, cols } of column.references ?? []) {
            const key = JSON.stringify([oid, ftable, cols, fcols]);
            if (seen.has(key)) {
              continue;
            }
            seen.add(key);
            const source = tables.find((t) => t.name === ftable);
            if (!source) {
              console.warn(
                `Referenced table ${ftable} not found for column ${column.name}`,
              );
              continue;
            }
            fkeys.push({
              table_oid: oid,
              ftable_oid: source.oid,
              columnPairs: cols.map((name, index) => ({
                source: source.columns.find((c) => c.name === fcols[index]),
                target: columns.find((c) => c.name === name),
              })),
              on_delete_action: "NO ACTION",
              on_update_action: "NO ACTION",
            });
          }
        }
      }
    }
    const defaultIconColor = getCssVariableValue("--text-2");
    const columnConstraintIcons = {
      pkey: await fetchSVGImage("Key", defaultIconColor),
      fkey: await fetchSVGImage("KeyLink", defaultIconColor),
      unique: await fetchSVGImage("AlphaU", defaultIconColor),
      nullable: await fetchSVGImage("AlphaN", defaultIconColor),
    };

    const getRefs = (oid: number, relType: "references" | "referencedBy") => {
      return fkeys
        .filter(
          ({ table_oid, ftable_oid }) =>
            (relType === "referencedBy" ? ftable_oid : table_oid) === oid,
        )
        .map((c) => (relType === "referencedBy" ? c.table_oid : c.ftable_oid));
    };

    const allTableMostReferencedTop = tables
      .map((t) => ({
        ...t,
        references: getRefs(t.oid, "references"),
        referencedBy: getRefs(t.oid, "referencedBy"),
      }))
      .sort((a, b) => b.referencedBy.length - a.referencedBy.length);

    const colors = COLOR_PALETTE.slice(0);
    const schemaColorMap = new Map<string, string>();
    const upsertSchemaColorMap = (schema: string) => {
      if (schemaColorMap.has(schema)) return schemaColorMap.get(schema)!;
      const color = colors.shift() ?? getCssVariableValue("--text-2");
      schemaColorMap.set(schema, color);
      return color;
    };
    const allTablesWithRootColor = allTableMostReferencedTop.map((t) => ({
      ...t,
      /** Root color assigned to top most referenced tables  */
      rootColor:
        columnColorMode === "schema" ?
          upsertSchemaColorMap(t.qualifiedNameParts.schema)
        : t.references.length || t.referencedBy.length ? colors.shift()
        : undefined,
    }));
    const tablesWithPositions = await Promise.all(
      allTablesWithRootColor.map(async (t) => {
        return {
          ...t,
          position: dbConf.table_schema_positions?.[t.name],
          iconImage:
            !t.icon ? undefined : (
              await fetchSVGImage(
                t.icon,
                columnColorMode === "root" || columnColorMode === "schema" ?
                  (t.rootColor ?? defaultIconColor)
                : defaultIconColor,
              )
            ),
        };
      }),
    );

    return {
      tablesWithPositions,
      fkeys,
      columnConstraintIcons,
      schemaColorMap,
    };
  }, [columnColorMode, dbConf, dbTables, sql]);

  return { schemaInfo, dbConfId: dbConf?.id, dbConf };
};

const fetchSVGImage = (iconName: string, currentFillColor: string) => {
  return fetchNamedSVG(iconName).then((rawSvgString) => {
    if (!rawSvgString) return;
    const svgString = rawSvgString.replaceAll("currentcolor", currentFillColor);
    return new Promise<HTMLImageElement>((resolve) => {
      // Create a data URL
      const img = new Image();
      img.src =
        "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgString);

      img.onload = function () {
        resolve(img);
      };
    });
  });
};
