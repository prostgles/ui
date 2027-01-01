import { USER_TYPES } from "@common/authTypesAndConstants";
import {
  tableMightBeUndefinedDueToAccessControl,
  type CONNECTION_CONFIG_SECTIONS,
} from "@common/utils";
import { FlexRow } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import type { TabItem } from "@components/Tabs";
import Tabs from "@components/Tabs";
import {
  mdiAccountKey,
  mdiAccountMultiple,
  mdiApplicationBracesOutline,
  mdiApplicationBracketsOutline,
  mdiChartLine,
  mdiCogSyncOutline,
  mdiDatabaseSync,
  mdiImage,
  mdiLanguageTypescript,
  mdiPencil,
  mdiSecurity,
  mdiTableEdit,
} from "@mdi/js";
import { AuthProviderSetup } from "@pages/ServerSettings/AuthProvidersSetup/AuthProvidersSetup";
import { SecuritySettings } from "@pages/ServerSettings/SecuritySettings";
import React, { useMemo } from "react";
import { t } from "../../i18n/i18nUtils";
import { NewConnection } from "../../pages/NewConnection/NewConnectionForm";
import { usePrgl } from "../../pages/ProjectConnection/PrglContextProvider";
import type { Connections } from "../../pages/ProjectConnection/ProjectConnection";
import { TopControls } from "../../pages/TopControls";
import { dataCommand } from "../../Testing";
import { AccessControl } from "../AccessControl/AccessControl";
import { useAccessControlSearchParams } from "../AccessControl/useAccessControlSearchParams";
import { BackupsControls } from "../BackupAndRestore/BackupsControls";
import { APIDetails } from "../ConnectionConfig/APIDetails/APIDetails";
import { FileTableConfigControls } from "../FileTableControls/FileTableConfigControls";
import { StatusMonitor } from "../StatusMonitor/StatusMonitor";
import { TableConfig } from "../TableConfig/TableConfig";
import { ServerSideFunctions } from "./ServerSideFunctions";
import { useConnectionConfigSearchParams } from "./useConnectionConfigSearchParams";
import { WebAppConfig } from "./WebApp/WebAppConfig";
import { ConnectionConfigSync } from "./ConnectionConfigSync";
import { UserManager } from "../UserManager";
import { canManageBusinessAccess } from "@common/authTypesAndConstants";

type ConnectionConfigProps = Pick<
  React.HTMLAttributes<HTMLDivElement>,
  "style" | "className" | "children"
> & {
  connection: Connections;
};

export const ConnectionConfig = (props: ConnectionConfigProps) => {
  const { className = "", style = {}, connection } = props;
  const prgl = usePrgl();
  const canManageMembers = canManageBusinessAccess(prgl.user?.type);
  const { serverState, dbs, connectionId, db, dbsMethods } = prgl;
  const propsWithPrgl = useMemo(() => ({ ...props, prgl }), [props, prgl]);
  const disabledText =
    prgl.user?.type === USER_TYPES.ADMIN ?
      undefined
    : t.ConnectionConfig["Must be admin to access this"];
  const stateDisabledInfo =
    connection.is_state_db ?
      t.TopControls["Not allowed for state database"]
    : undefined;
  const { isElectron } = serverState;

  const acParams = useAccessControlSearchParams();
  const sectionItems = useMemo(
    () =>
      ({
        members: {
          label: "Users",
          leftIconPath: mdiAccountMultiple,
          disabledText:
            stateDisabledInfo ||
            (!canManageMembers ? "Connection admin required" : undefined),
          listProps: dataCommand("config.members"),
          content: <UserManager />,
        },
        details: {
          label: t.ConnectionConfig["Connection details"],
          leftIconPath: mdiPencil,
          disabledText: disabledText || stateDisabledInfo,
          listProps: dataCommand("config.details"),
          content: (
            <NewConnection
              showTitle={false}
              prglState={prgl}
              contentOnly={true}
              db={db}
              sql={prgl.sql}
              initialConnection={connection}
            />
          ),
        },
        status: {
          label: t.ConnectionConfig["Status monitor"],
          listProps: dataCommand("config.status"),
          leftIconPath: mdiChartLine,
          disabledText:
            !dbsMethods.getStatus ? "Must be admin to access this" : undefined,
          content:
            !dbsMethods.getStatus || !dbsMethods.runConnectionQuery ?
              null
            : <StatusMonitor connectionId={connectionId} />,
        },
        access_control: {
          label: t.ConnectionConfig["Access control"],
          listProps: dataCommand("config.ac"),
          leftIconPath: mdiAccountMultiple,
          disabledText:
            (!canManageMembers ? "Connection admin required" : undefined) ||
            stateDisabledInfo ||
            (isElectron ? "Not available for desktop" : undefined),
          content: (
            <AccessControl className="min-h-0" prgl={prgl} {...acParams} />
          ),
        },
        file_storage: {
          label: t.ConnectionConfig["File storage"],
          listProps: dataCommand("config.files"),
          leftIconPath: mdiImage,
          disabledText: disabledText || stateDisabledInfo,
          content: <FileTableConfigControls {...propsWithPrgl} />,
        },
        backups: {
          label: t.ConnectionConfig["Backup/Restore"],
          listProps: dataCommand("config.bkp"),
          leftIconPath: mdiDatabaseSync,
          disabledText,
          content: <BackupsControls />,
        },
        authentication: {
          label: t.ServerSettings.Authentication,
          listProps: dataCommand("config.auth"),

          disabledText:
            disabledText ||
            stateDisabledInfo ||
            (isElectron ? "Not available for desktop" : undefined),

          hide: serverState.isElectron,
          leftIconPath: mdiAccountKey,
          content: <AuthProviderSetup connectionId={connectionId} />,
        },
        API: {
          label: t.ConnectionConfig["API"],
          listProps: dataCommand("config.api"),
          leftIconPath: mdiApplicationBracesOutline,
          disabledText: disabledText,
          //  ||
          // (isElectron ? "Not available for desktop" : undefined),
          content: <APIDetails {...prgl} />,
        },
        webApp: {
          label: "Web App",
          listProps: dataCommand("config.webApp"),
          leftIconPath: mdiApplicationBracketsOutline,
          disabledText: disabledText || stateDisabledInfo,
          content: <WebAppConfig />,
        },
        security: {
          label: t.ServerSettings["Security"],
          listProps: dataCommand("config.security"),
          hide: serverState.isElectron,
          leftIconPath: mdiSecurity,
          content: <SecuritySettings connectionId={connectionId} />,
        },
        table_config: {
          label: (
            <>
              {t.ConnectionConfig["Table config"]}{" "}
              <span className="text-2 font-14">
                ({t.ConnectionConfig.experimental})
              </span>
            </>
          ),
          disabledText: disabledText || stateDisabledInfo,
          listProps: dataCommand("config.tableConfig"),
          leftIconPath: mdiTableEdit,
          content: <TableConfig {...propsWithPrgl} />,
        },
        methods: {
          label: (
            <>
              {t.ConnectionConfig["Server-side functions"]}{" "}
              <span className="text-2 font-14">
                ({t.ConnectionConfig.experimental})
              </span>
            </>
          ),
          disabledText: disabledText || stateDisabledInfo,
          listProps: dataCommand("config.methods"),
          leftIconPath: mdiLanguageTypescript,
          content: <ServerSideFunctions />,
        },
        config: {
          label: <>Config sync</>,
          disabledText: disabledText || stateDisabledInfo,
          listProps: dataCommand("config.config"),
          leftIconPath: mdiCogSyncOutline,
          content: <ConnectionConfigSync />,
        },
      }) as const satisfies Record<
        (typeof CONNECTION_CONFIG_SECTIONS)[number],
        TabItem
      >,
    [
      acParams,
      connection,
      connectionId,
      db,
      dbsMethods.getStatus,
      dbsMethods.runConnectionQuery,
      disabledText,
      isElectron,
      prgl,
      propsWithPrgl,
      serverState.isElectron,
      stateDisabledInfo,
      canManageMembers,
    ],
  );
  const availableSections =
    prgl.user?.type === USER_TYPES.ADMIN ?
      sectionItems
    : {
        members: sectionItems.members,
        access_control: sectionItems.access_control,
      };
  const { activeSection, setSection } =
    useConnectionConfigSearchParams(availableSections);

  return (
    <div className={`flex-col f-1 min-s-0 ${className}`} style={style}>
      <TopControls
        location="config"
        prgl={prgl}
        loadedSuggestions={undefined}
      />

      <div className="flex-col f-1 min-h-0 as-center  bg-color-2 w-full pt-1">
        <Tabs
          variant={{
            controlsBreakpoint: 200,
            contentBreakpoint: 500,
            controlsCollapseWidth: 350,
          }}
          className="f-1 as-center w-full shadow"
          style={{ maxWidth: "1200px" }}
          activeKey={activeSection}
          compactMode={window.isMediumWidthScreen ? "hide-label" : undefined}
          onChange={(section) => {
            setSection({ section });
          }}
          items={availableSections}
          contentClass="o-auto flex-row jc-center bg-color-2 f-1"
          onRender={(item) => (
            <div className="flex-col f-1  min-w-0 bg-color-0 shadow">
              <FlexRow
                className="w-full text-0"
                style={{
                  paddingLeft: window.isLowWidthScreen ? "16px" : "32px",
                }}
              >
                {item.leftIconPath && (
                  <Icon size={1.5} path={item.leftIconPath} />
                )}
                <h2>{item.label}</h2>
              </FlexRow>
              <div
                className={
                  " f-1 o-auto flex-row w-full " +
                  (window.isLowWidthScreen ? "p-1" : " p-2  ")
                }
                style={{ alignSelf: "stretch" }}
              >
                {item.content}
              </div>
            </div>
          )}
        />
      </div>
    </div>
  );
};
