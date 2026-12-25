import { USER_TYPES } from "@common/authTypesAndConstants";
import Loading from "@components/Loader/Loading";
import type {
  MultiSyncHandles,
  SingleSyncHandles,
} from "prostgles-client/dist/SyncedTable/SyncedTable";
import React, { useLayoutEffect, useState } from "react";
import RTComp, { type DeepPartial, type DeltaOfData } from "../RTComp";
import { getSqlSuggestions } from "../SQLEditor/SQLEditorSuggestions";
import type { DBObject } from "../SearchAll/SearchAll";

import { getConnectionPaths } from "@common/utils";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow } from "@components/Flex";
import { mdiArrowLeft } from "@mdi/js";
import { isEmpty } from "prostgles-types";
import type { NavigateFunction } from "react-router";
import { useNavigate } from "react-router";
import type { Prgl } from "../../App";
import { createReactiveState } from "../../appUtils";
import { usePrgl } from "../../pages/ProjectConnection/PrglContextProvider";
import { TopControls } from "../../pages/TopControls";
import { DashboardMenu } from "../DashboardMenu/DashboardMenu";
import { setShowSection } from "src/app/CommandPalette/commandPaletteStore";
import type { ActiveRow } from "../W_Table/W_Table";
import { getWorkspacePath } from "../WorkspaceMenu/useWorkspaces";
import type { LocalSettings } from "../localSettings";
import { useLocalSettings } from "../localSettings";
import { CloseSaveSQLPopup } from "./CloseSaveSQLPopup";
import { DashboardCenteredLayoutResizer } from "./DashboardCenteredLayoutResizer";
import type { ViewRendererProps } from "./ViewRenderer";
import { ViewRendererWrapped } from "./ViewRenderer";
import { cloneWorkspace, canCreateWorkspace } from "./cloneWorkspace";
import type {
  LinkSyncItem,
  LoadedSuggestions,
  WindowSyncItem,
  Workspace,
  WorkspaceSchema,
  WorkspaceSyncItem,
} from "./dashboardUtils";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import { TopHeaderClassName } from "./dashboardUtils";
import type { ChartType } from "@common/ColumnConfig/WindowData";

const FORCED_REFRESH_PREFIX = "force-" as const;
export const CENTERED_WIDTH_CSS_VAR = "--centered-width";
export type DashboardProps = {
  prgl: Prgl;
  workspaceId?: string;
  localSettings: LocalSettings;
  onLoaded: VoidFunction;
  navigate: NavigateFunction;
  singleView: boolean;
};
export type DashboardState = {
  // tables?: DBSchemaTableWithRenderInfo[];
  loading: boolean;
  minimised: boolean;
  namePopupWindow?: { w: WindowSyncItem; node: HTMLButtonElement };

  /* Updated after FileImport closes */
  imported?: number;

  suggestions?: LoadedSuggestions;

  db_objects?: DBObject[];

  wspError?: unknown;
  error?: unknown;
  reRender?: number;

  /**
   * If true then hide some dashboard controls (close window, minimize, window menus)
   */
  isReadonly?: boolean;
};
export type DashboardData = {
  links: LinkSyncItem[];
  linksSync?: MultiSyncHandles<LinkSyncItem>;
  closedWindows: WindowSyncItem[];
  allWindows: WindowSyncItem[];
  windows: WindowSyncItem[];
  windowsSync?: MultiSyncHandles<WindowData<ChartType>>;
  workspace?: WorkspaceSyncItem;
  workspaceSync?: SingleSyncHandles<Workspace>;
};

export class _Dashboard extends RTComp<
  DashboardProps,
  DashboardState,
  DashboardData
> {
  state: DashboardState = {
    loading: true,
    minimised: false,
    imported: 0,
  };
  d: DashboardData = {
    closedWindows: [],
    allWindows: [],
    windows: [],
    links: [],
    linksSync: undefined,
  };

  onUnmount() {
    this.clearWorkspaceSyncs();
  }

  workspaceLoadId = 0;
  workspaceSyncCleanups: VoidFunction[] = [];
  clearWorkspaceSyncs = () => {
    this.workspaceLoadId++;
    this.workspaceSyncCleanups.forEach((cleanup) => cleanup());
    this.workspaceSyncCleanups = [];
  };

  loadingSchema: DashboardState["suggestions"];
  loadSchema = async (force = false): Promise<void> => {
    const { connectionId, sql } = this.props.prgl;
    const workspace = this.d.workspace;
    const dbKey =
      force ? `${FORCED_REFRESH_PREFIX}${Date.now()}` : this.props.prgl.dbKey;
    if (
      workspace &&
      (this.loadingSchema?.dbKey !== dbKey || force) &&
      connectionId
    ) {
      this.loadingSchema = {
        dbKey,
        settingSuggestions: [],
        connectionId,
        suggestions: [],
        onRenew: () => this.loadSchema(true),
      };

      const ns: Pick<DashboardState, "suggestions" | "loading" | "error"> = {
        // tables,
        loading: false,
        error: undefined,
        suggestions: undefined,
      };

      try {
        if (sql) {
          const suggestions = await getSqlSuggestions(sql);
          const schema = {
            ...suggestions,
            connectionId,
            dbKey,
          };
          this.loadingSchema = { ...this.loadingSchema, ...schema };
          ns.suggestions = { ...this.loadingSchema };
        }
      } catch (e) {
        this.loadingSchema = undefined;
        console.error("Issue with getSuggestions:", e);
      }
      this.props.onLoaded();
      this.setState(ns);
    }
  };

  loadingTables = false;
  syncsSet = false;
  onDelta = async (
    dp: Partial<DashboardProps> | undefined,
    ds: DashboardState,
    dd: DeltaOfData<DashboardData>,
  ) => {
    const delta = { ...dp, ...ds, ...dd };
    const {
      prgl: { connectionId, dbs },
      workspaceId,
    } = this.props;
    const { workspace } = this.d;
    const user_id = this.props.prgl.user?.id;
    let ns: Partial<DashboardState> = {};

    const workspaces = dbs.workspaces;
    if (
      workspaces.syncOne &&
      (!this.syncsSet || (dp && "workspaceId" in dp)) &&
      connectionId
    ) {
      this.syncsSet = true;
      this.clearWorkspaceSyncs();
      const workspaceLoadId = this.workspaceLoadId;
      const isCurrentWorkspace = () =>
        this.mounted &&
        workspaceLoadId === this.workspaceLoadId &&
        workspaceId === this.props.workspaceId;
      const trackSync = <T extends { $unsync: VoidFunction }>(sync: T) => {
        if (isCurrentWorkspace()) {
          this.workspaceSyncCleanups.push(() => sync.$unsync());
        } else {
          sync.$unsync();
        }
        return sync;
      };
      this.setState({ wspError: undefined, error: undefined });

      const wspFilter = { connection_id: connectionId, deleted: false };
      const wspCount = +(await workspaces.count(wspFilter));
      if (!wspCount) {
        const defaultIsDeleted = +(await workspaces.count({
          connection_id: connectionId,
          name: "default",
          deleted: true,
        }));

        await workspaces.insert(
          {
            connection_id: connectionId,
            name: !defaultIsDeleted ? "default" : `default ${Date.now()}`,
            ...({} as Pick<WorkspaceSchema, "user_id" | "last_updated">),
          },
          { onConflict: "DoNothing" },
        );
      }
      let currentWorkspace: Workspace | undefined;
      try {
        currentWorkspace = await workspaces.findOne(
          workspaceId ? { id: workspaceId, ...wspFilter } : wspFilter,
          { orderBy: { last_used: -1 } },
        );

        const requestedWorkspaceId = currentWorkspace?.id;
        currentWorkspace = await cloneEditableWorkspaces({
          dbs,
          user_id,
          isAdmin: this.props.prgl.user?.type === USER_TYPES.ADMIN,
          currentWorkspace,
        });
        if (!isCurrentWorkspace()) return;
        if (currentWorkspace && requestedWorkspaceId !== currentWorkspace.id) {
          window.location.href = getWorkspacePath(
            this.props.prgl.connection,
            currentWorkspace,
          );
        }
      } catch (e) {
        if (!isCurrentWorkspace()) return;
        this.setState({ wspError: e });
        return;
      }

      if (!currentWorkspace) {
        this.setState({ wspError: true });
        return;
      }

      const validatedCols = await this.props.prgl.dbs.workspaces
        .getColumns("en", {
          rule: "update",
          filter: { id: currentWorkspace.id },
        })
        .catch((error) => {
          console.error(error);
          return [];
        });

      const isReadonly = validatedCols.every((c) => !c.update);
      if (!isCurrentWorkspace()) return;
      const { connection } = this.props.prgl;
      window.document.title = `Prostgles UI - ${connection.name || connection.db_host}`;

      /* Keep the previous workspace visible until all initial sync data is ready. */
      let pendingData: DeepPartial<DashboardData> | undefined = {};
      const setWorkspaceData = (
        data: DeepPartial<DashboardData>,
        delta: DeepPartial<DashboardData> = data,
      ) => {
        if (!isCurrentWorkspace()) return;
        if (!pendingData) {
          this.setData(data, delta);
          return;
        }
        Object.assign(pendingData, data);
        if (
          !pendingData.workspace ||
          !pendingData.windows ||
          !pendingData.links ||
          !pendingData.windowsSync
        ) {
          return;
        }
        const loadedData = pendingData;
        pendingData = undefined;
        this.checkedIfNoOpenWindows = false;
        this.menuAnchorState.set(undefined);
        this.setState({ isReadonly, namePopupWindow: undefined });
        this.setData(loadedData);
      };

      let updatedLastUsed = false;
      const workspaceSync = await workspaces.syncOne(
        { id: currentWorkspace.id, deleted: false },
        { handlesOnData: true } as const,
        (workspace, delta) => {
          if (!isCurrentWorkspace()) {
            return;
          }
          if (!updatedLastUsed) {
            updatedLastUsed = true;
            void workspace.$update({ last_used: new Date().toISOString() });
          }
          setWorkspaceData(
            { workspace },
            { workspace: delta as typeof workspace },
          );
        },
      );
      trackSync(workspaceSync);
      if (!isCurrentWorkspace()) return;

      const linksSync = await dbs.links.sync?.(
        { workspace_id: currentWorkspace.id },
        { handlesOnData: true },
        (links, delta) => {
          if (!isCurrentWorkspace()) {
            return;
          }

          setWorkspaceData({ links }, { links: delta as any });
        },
      );
      if (linksSync) trackSync(linksSync);
      if (!isCurrentWorkspace()) return;

      const windowsSync = await dbs.windows.sync?.(
        { workspace_id: currentWorkspace.id },
        { handlesOnData: true, select: "*" } as const,
        (windowSyncItems, deltas) => {
          if (!isCurrentWorkspace()) return;
          const wnds = windowSyncItems as WindowSyncItem[];
          const windows = wnds.sort(
            (a, b) => +a.last_updated - +b.last_updated,
          );
          const closedWindows = windows.filter(
            (w) => w.closed && !w.table_name && w.name,
          );
          const openWindows = windows.filter((w) => !w.closed);

          /** Dashboard only re-renders on window ids or names change OR linked windows filters change
           * Maybe ....
           */
          const stringOpts = (w: WindowSyncItem) =>
            [
              w.id,
              w.type,
              this.props.singleView && w.name,
              this.props.singleView && w.title,
              w.fullscreen,
              JSON.stringify(w.filter),
              JSON.stringify(w.having),
              w.parent_window_id,
              w.minimised,
              w.created,
              w.parent_window_options?.position,
              w.parent_window_options?.sizePercentage,
            ].join();
          if (
            !pendingData &&
            this.d.windows.map(stringOpts).sort().join() ===
              openWindows.map(stringOpts).sort().join()
          ) {
            return;
          }
          setWorkspaceData(
            { allWindows: windows, windows: openWindows, closedWindows },
            { windows: deltas as DeepPartial<WindowSyncItem[]> },
          );
        },
      );
      if (windowsSync) trackSync(windowsSync);
      setWorkspaceData({
        windowsSync,
        workspaceSync,
        linksSync,
        ...(!dbs.links.sync && { links: [] }),
      });
      return;
    }

    void this.checkIfNoOpenWindows();

    const needToRecalculateCounts =
      "workspace" in delta &&
      ((delta.workspace && "hideCounts" in delta.workspace) ||
        delta.workspace?.options?.tableListEndInfo ||
        delta.workspace?.options?.tableListSortBy);
    const schemaChanged = this.props.prgl.dbKey !== this.loadingSchema?.dbKey;
    const dataWasImported = !!delta.imported;

    if (
      workspace &&
      (schemaChanged || needToRecalculateCounts || dataWasImported)
    ) {
      void this.loadSchema();
    }

    if (dd) {
      ["windows", "workspace", "links"].map((key) => {
        if (dd[key]) ns[key] = { ...dd[key] };
      });
      if (isEmpty(ns) && dd.windowsSync) {
        ns = { reRender: Date.now() };
      }
    }
    if (!isEmpty(ns)) {
      this.setState(ns as any);
    }
  };

  checkedIfNoOpenWindows = false;
  checkIfNoOpenWindows = async () => {
    const {
      prgl: { dbs },
    } = this.props;
    const workspaceId = this.d.workspace?.id;
    if (
      workspaceId &&
      !this.d.windows.some(
        (w) => w.workspace_id === workspaceId && !w.closed,
      ) &&
      !this.checkedIfNoOpenWindows
    ) {
      this.checkedIfNoOpenWindows = true;
      const hasOpenWindows = await dbs.windows.findOne(
        {
          workspace_id: workspaceId,
          closed: false,
        },
        { select: "" },
      );
      if (!hasOpenWindows) {
        const menuBtn = document.querySelector<HTMLButtonElement>(
          `[data-command="menu"]`,
        );
        menuBtn?.click();
      }
    }
  };

  /**
   * Used to reduce useless re-renders
   */
  menuAnchorState = createReactiveState<HTMLElement | undefined>(undefined);

  isOk = false;
  render() {
    const { localSettings, prgl } = this.props;
    const { connectionId, connection } = prgl;
    const {
      // tables,
      loading,
      isReadonly,
      suggestions,
      wspError,
      error,
      namePopupWindow,
    } = this.state;

    const { centeredLayout } = localSettings;

    if (wspError || error) {
      const errorNode =
        wspError ?
          <FlexCol className="w-full h-full ai-center text-0 pt-2">
            Workspace not found
            <Btn
              color="action"
              variant="filled"
              asNavLink={true}
              href={getConnectionPaths(connection).dashboard}
              iconPath={mdiArrowLeft}
            >
              Go back
            </Btn>
          </FlexCol>
        : <ErrorComponent error={error} />;
      return <div className="flex-col p-1 text-white">{errorNode}</div>;
    }

    const { windowsSync, workspace } = this.d;

    if (!windowsSync || !workspace) {
      let loadingMessage = "";
      if (!windowsSync || !workspace) {
        loadingMessage = "Loading dashboard...";
      }
      return (
        <div className="absolute flex-row bg-color-0 " style={{ inset: 0 }}>
          <Loading
            id="main"
            message={loadingMessage}
            className="m-auto"
            refreshPageTimeout={5000}
          />
        </div>
      );
    }

    this.isOk = true;

    const pinnedMenu = getIsPinnedMenu(prgl.user);
    const dashboardMenu = (
      <DashboardMenu
        menuAnchorState={this.menuAnchorState}
        prgl={prgl}
        suggestions={suggestions}
        workspace={workspace}
      />
    );
    const pinnedDashboardMenu = pinnedMenu ? dashboardMenu : null;
    const popupDashboardMenu = pinnedDashboardMenu ? null : dashboardMenu;

    const getCenteredEdgeStyle = (): React.CSSProperties | undefined =>
      !centeredLayout?.enabled ?
        undefined
      : {
          flex: pinnedDashboardMenu ? 0.5 : 0,
          minWidth: pinnedDashboardMenu ? "200px" : 0,
          width:
            prgl.user?.options?.pinnedMenuWidth ?
              `${prgl.user.options.pinnedMenuWidth}px`
            : "auto",
          maxWidth: `calc((100% - var(${CENTERED_WIDTH_CSS_VAR}))/2)`,
          overflow: "hidden",
          display: "flex",
        };

    const centeredWidth =
      !centeredLayout?.enabled ? undefined : `var(${CENTERED_WIDTH_CSS_VAR})`;
    const centerStyle: React.CSSProperties | undefined =
      !centeredWidth ? undefined : (
        {
          flex: 1000,
          minWidth: 0,
          width: centeredWidth,
          maxWidth: centeredWidth,
          margin: "0 auto",
        }
      );

    return (
      <FlexCol
        className={"Dashboard gap-0 f-1 min-w-0 min-h-0 w-full "}
        style={{
          maxWidth: "100vw",
          opacity: connectionId ? 1 : 0,
          transition: "opacity .5s",
          ...(centeredLayout?.enabled && {
            [CENTERED_WIDTH_CSS_VAR]: `${centeredLayout.maxWidth}px`,
          }),
        }}
      >
        <div
          className={`${TopHeaderClassName} f-0 flex-row  min-h-0 min-w-0 o-hidden`}
        >
          <>{popupDashboardMenu}</>
          <TopControls
            onClickSearchAll={() => {
              this.menuAnchorState.set(undefined);
              setShowSection("commands");
            }}
            onClick={(e) => {
              this.menuAnchorState.set(e.currentTarget);
            }}
            location="workspace"
            pinned={pinnedMenu}
            prgl={this.props.prgl}
            workspace={workspace}
            loadedSuggestions={suggestions}
          />
        </div>

        <CloseSaveSQLPopup
          namePopupWindow={namePopupWindow}
          onClose={() => this.setState({ namePopupWindow: undefined })}
          windows={this.d.windows}
        />

        <div
          className="Dashboard_Wrapper min-h-0 f-1 flex-row relative"
          style={{
            gap: "1px",
            marginTop: "1px",
          }}
        >
          <div style={getCenteredEdgeStyle()}>{pinnedDashboardMenu}</div>

          <FlexRow
            style={centerStyle}
            className="Dashboard_MainContentWrapper f-1 gap-0 relative ai-none jc-none"
          >
            <DashboardCenteredLayoutResizer />
            {Boolean(connectionId) && (
              <ViewRendererWrapped
                key={workspace.id}
                /** Do not re-render on dbKey change because it breaks sql editor */
                // key={prgl.dbKey}
                isReadonly={isReadonly}
                singleView={this.props.singleView}
                workspace={workspace}
                links={this.d.links}
                windows={this.d.windows}
                onCloseUnsavedSQL={(q, e) => {
                  this.setState({
                    namePopupWindow: { w: q, node: e.currentTarget },
                  });
                }}
                suggestions={suggestions}
              />
            )}
          </FlexRow>

          <div
            style={{
              ...getCenteredEdgeStyle(),
              /** Ensure right section shrinks to 0 if the left dashboard menu is pinned and we have a centered layout */
              ...(!!pinnedDashboardMenu && { minWidth: 0 }),
            }}
          ></div>
        </div>

        {loading ?
          <Loading className="p-2" />
        : null}
      </FlexCol>
    );
  }
}

export const Dashboard = (
  p: Omit<DashboardProps, "localSettings" | "navigate" | "prgl" | "singleView">,
) => {
  const localSettings = useLocalSettings();
  const navigate = useNavigate();
  const prgl = usePrgl();
  const [isNarrowScreen, setIsNarrowScreen] = useState(window.isLowWidthScreen);
  useLayoutEffect(() => {
    const updateScreenWidth = () => setIsNarrowScreen(window.isLowWidthScreen);
    window.addEventListener("resize", updateScreenWidth);
    return () => window.removeEventListener("resize", updateScreenWidth);
  }, []);
  return (
    <_Dashboard
      {...p}
      prgl={prgl}
      localSettings={localSettings}
      navigate={navigate}
      singleView={isNarrowScreen}
    />
  );
};

export type CommonWindowProps<T extends ChartType = ChartType> = Pick<
  DashboardProps,
  "prgl"
> & {
  key: string;
  "data-key": string;
  "data-table-name": string | null;
  "data-view-type":
    "table" | "map" | "timechart" | "sql" | "card" | "method" | "barchart";
  "data-title": string;
  "data-links-to": string;
  w: WindowSyncItem<T>;
  childWindows: WindowSyncItem[];
  getLinksAndWindows: () => {
    links: LinkSyncItem[];
    windows: WindowSyncItem<ChartType>[];
  };

  /**
   * e is undefined when the table window was closed due to dropped table
   */
  onClose: (
    e: React.MouseEvent<HTMLButtonElement, MouseEvent> | undefined,
  ) => any;
  /**
   * used to force re-render after links changed
   */
  onForceUpdate: () => void;
  titleIcon?: React.ReactNode;
  isReadonly: boolean;
  suggestions: LoadedSuggestions | undefined;
  myLinks: LinkSyncItem[];
  active_row: ActiveRow | undefined;
  workspace: WorkspaceSyncItem;
} & Pick<ViewRendererProps, "searchParams" | "setSearchParams">;

export const getIsPinnedMenu = (user: Prgl["user"]) => {
  return (user?.options?.pinnedMenu ?? true) && !window.isLowWidthScreen;
};

const cloneEditableWorkspaces = async ({
  dbs,
  user_id,
  isAdmin,
  currentWorkspace,
}: {
  dbs: Prgl["dbs"];
  user_id: string | undefined;
  isAdmin: boolean;
  currentWorkspace: Workspace | undefined;
}): Promise<Workspace | undefined> => {
  if (isAdmin || !user_id || !canCreateWorkspace(dbs)) {
    return currentWorkspace;
  }

  /** Clone published editable workspaces */
  const editablePublished = await dbs.workspaces.find({
    published: true,
    user_id: { $ne: user_id },
    layout_mode: { $isDistinctFrom: "fixed" },
    $notExistsJoined: {
      workspaces: {
        user_id,
      },
    },
  });
  await Promise.all(
    editablePublished.map(async (wsp) => {
      return cloneWorkspace(dbs, wsp.id, true);
    }),
  );

  if (
    currentWorkspace?.published &&
    currentWorkspace.user_id !== user_id &&
    currentWorkspace.layout_mode !== "fixed"
  ) {
    return await dbs.workspaces.findOne({
      parent_workspace_id: currentWorkspace.id,
    });
  }

  return currentWorkspace;
};
