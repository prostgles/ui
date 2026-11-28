import type {
  LayoutConfig,
  WorkspaceInsertModel,
} from "@common/DashboardTypes";
import { type DBSSchema, type DBSSchemaForInsert } from "@common/publishUtils";
import { randomUUID } from "crypto";
import type { DBSClient } from "../..";
import {
  omitKeys,
  postgresToTsType,
  type ColumnInfo,
  type ValidatedColumnInfo,
} from "prostgles-types";
import { loadGeneratedBarchart } from "./loadGeneratedBarchart";
import { loadGeneratedMap } from "./loadGeneratedMap";
import { loadGeneratedTable } from "./loadGeneratedTable";
import { loadGeneratedTimechart } from "./loadGeneratedTimechart";

export const loadGeneratedWorkspaces = async (
  generatedWorkspaces: WorkspaceInsertModel[],
  {
    dbs,
    connectionId,
    tables: schema,
    userId,
    toolUseId,
    config,
  }: {
    dbs: DBSClient;
    connectionId: string;
    tables: { name: string; columns: ColumnInfo[] }[];
    userId: string;
    toolUseId?: string;
    config?: "shared" | "reset-shared";
  },
) => {
  const tables: WorkspaceTable[] = schema.map(({ name, columns }) => ({
    name,
    columns: columns.map((column) => ({
      ...column,
      tsDataType: postgresToTsType(column.udt_name),
    })),
  }));
  if (config && generatedWorkspaces.length) {
    const existingWorkspaces = await dbs.workspaces.find({
      connection_id: connectionId,
      name: { $in: generatedWorkspaces.map(({ name }) => name) },
      published: true,
    });
    if (config === "reset-shared") {
      const workspaceIds = existingWorkspaces.map(({ id }) => id);
      await dbs.windows.delete({ workspace_id: { $in: workspaceIds } });
      await dbs.workspaces.delete({ id: { $in: workspaceIds } });
    } else {
      const existingNames = new Set(existingWorkspaces.map(({ name }) => name));
      generatedWorkspaces = generatedWorkspaces.filter(
        ({ name }) => !existingNames.has(name),
      );
    }
  }

  const insertedWorkspaces: DBSSchema["workspaces"][] = [];
  const metadata = { user_id: userId, last_updated: Date.now().toString() };
  for (const workspace of generatedWorkspaces) {
    const windowIds = new Map(
      workspace.windows.map(({ id }) => [id, randomUUID()]),
    );
    const links: { w1_id: string; w2_id: string; options: LinkOption }[] = [];
    const windows = workspace.windows.map((generatedWindow) => {
      const id = windowIds.get(generatedWindow.id)!;
      let window: WindowInsertModel;
      if (generatedWindow.type === "barchart") {
        window = loadGeneratedBarchart(generatedWindow, tables);
      } else if (generatedWindow.type === "table") {
        window = loadGeneratedTable(generatedWindow, tables);
      } else if (generatedWindow.type === "map") {
        const map = loadGeneratedMap(generatedWindow, workspace);
        window = map.window;
        links.push(
          ...map.links.map(({ sourceWindowId, options }) => ({
            w1_id: sourceWindowId ? windowIds.get(sourceWindowId)! : id,
            w2_id: id,
            options,
          })),
        );
      } else if (generatedWindow.type === "timechart") {
        const chart = loadGeneratedTimechart(generatedWindow);
        window = chart.window;
        links.push(
          ...chart.linkOptions.map((options) => ({
            w1_id: id,
            w2_id: id,
            options,
          })),
        );
      } else {
        window = {
          ...omitKeys(generatedWindow, ["id"]),
          name: generatedWindow.name || "Query",
        };
      }
      return { ...window, id, ...metadata };
    });
    const layout = structuredClone(workspace.layout);
    replaceLayoutIds(layout, windowIds);
    const inserted = await dbs.workspaces.insert(
      {
        name: workspace.name,
        icon: workspace.icon,
        layout,
        windows,
        connection_id: connectionId,
        ...metadata,
        ...(config && { published: true }),
        ...(toolUseId && { source: { tool_use_id: toolUseId } }),
        layout_mode: "fixed",
      },
      { returning: "*" },
    );
    if (links.length) {
      await dbs.links.insertMany(
        links.map((link) => ({
          ...link,
          workspace_id: inserted.id,
          ...metadata,
        })),
      );
    }
    insertedWorkspaces.push(inserted);
  }
  return insertedWorkspaces;
};

const replaceLayoutIds = (
  item: LayoutConfig,
  windowIds: Map<string, string>,
) => {
  item.id = windowIds.get(item.id) ?? item.id;
  if ("items" in item) {
    item.items.forEach((child) => replaceLayoutIds(child, windowIds));
  }
  if (item.type === "tab" && item.activeTabKey) {
    item.activeTabKey = windowIds.get(item.activeTabKey) ?? item.activeTabKey;
  }
};

export type WindowInsertModel = Omit<
  DBSSchemaForInsert["windows"],
  "last_updated" | "user_id"
>;

export type LinkOption = DBSSchema["links"]["options"];

export type WorkspaceTable = {
  name: string;
  columns: Pick<ValidatedColumnInfo, "name" | "udt_name" | "tsDataType">[];
};
