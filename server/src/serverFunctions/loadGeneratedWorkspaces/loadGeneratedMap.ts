import { getPaletteRGBColor } from "@common/ColumnConfig/COLOR_PALETTE";
import { OSM_TILE_URLS } from "@common/ColumnConfig/mapConstants";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import type {
  MapWindowInsertModel,
  WorkspaceInsertModel,
} from "@common/DashboardTypes";
import { defaultWindowOptions } from "../../tableConfig/tableConfigWindows";
import type { LinkOption, WindowInsertModel } from "./loadGeneratedWorkspaces";

export const loadGeneratedMap = (
  generatedWindow: MapWindowInsertModel,
  workspace: WorkspaceInsertModel,
) => {
  const links = generatedWindow.layers.map((layer, index) => {
    const options = {
      type: "map" as const,
      title: layer.title,
      columns: [
        {
          name: layer.geoColumn,
          colorArr: [...getPaletteRGBColor(index), 200],
        },
      ],
    };
    if (layer.type === "table") {
      const source = workspace.windows.find(({ id }) => id === layer.windowId);
      if (source?.type !== "table") {
        throw new Error(
          `Unknown source table window "${layer.windowId}" for map "${generatedWindow.id}"`,
        );
      }
      return {
        sourceWindowId: source.id,
        options: {
          ...options,
          dataSource: {
            type: "table",
            tableName: source.table_name,
            joinPath: layer.joinPath,
          },
        } satisfies LinkOption,
      };
    }
    /* Older generated SQL layers omit the type discriminator. */
    if ("sql" in layer) {
      return {
        options: {
          ...options,
          dataSource: { type: "sql", sql: layer.sql, withStatement: "" },
        } satisfies LinkOption,
      };
    }

    const { filter, table_name, filterOperand, quickFilterGroups } = layer;
    const smartGroupFilter =
      filter ?
        filterOperand === "OR" ?
          { $or: filter }
        : { $and: filter }
      : undefined;
    if (quickFilterGroups) {
      console.warn("Map with quickFilterGroups is not supported yet");
    }
    return {
      options: {
        ...options,
        dataSource: {
          type: "local-table",
          localTableName: table_name,
          smartGroupFilter,
        },
      } satisfies LinkOption,
    };
  });
  const tableSource = links
    .map(({ options }) => options.dataSource)
    .find((source) => source.type === "local-table" || source.type === "table");
  const { basemap, hideLayersBtn } = generatedWindow;
  return {
    window: {
      type: "map",
      title: generatedWindow.title,
      options: {
        ...(hideLayersBtn ? { hideLayersBtn } : defaultWindowOptions),
        ...(basemap && { tileURLs: OSM_TILE_URLS[basemap] }),
      } satisfies WindowData<"map">["options"],
      table_name:
        tableSource?.type === "table" ?
          tableSource.tableName
        : (tableSource?.localTableName ?? ""),
    } satisfies WindowInsertModel,
    links,
  };
};
