import { getConnectionPaths } from "@common/utils";
import type { DBSSchema } from "@common/publishUtils";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { Workspace } from "../Dashboard/dashboardUtils";
import type { DBS } from "../Dashboard/DBS";
import { canCreateWorkspace } from "../Dashboard/cloneWorkspace";

export const useWorkspaces = (
  dbs: DBS,
  userId: string,
  connectionId: string,
  isAdmin: boolean,
) => {
  const unsortedWorkspaces = useWorkspacesSync(dbs, connectionId);
  const canCreateWorkspaces = canCreateWorkspace(dbs);
  const workspaces = useMemo(() => {
    return (
      unsortedWorkspaces
        .slice(0)
        .sort((a, b) => +new Date(a.created!) - +new Date(b.created!))
        .map((wsp) => ({
          ...wsp,
          isMine: wsp.user_id === userId,
        }))
        /** Hide editable originals after personal clones are created */
        .filter(
          (wsp) =>
            isAdmin ||
            !canCreateWorkspaces ||
            wsp.isMine ||
            !wsp.published ||
            wsp.layout_mode === "fixed",
        )
    );
  }, [canCreateWorkspaces, unsortedWorkspaces, userId, isAdmin]);

  return { workspaces };
};

const WorkspaceIdSearchParam = "workspaceId" as const;
export const getWorkspacePath = (
  connection: Pick<DBSSchema["connections"], "url_path">,
  workspace: Pick<Workspace, "id">,
) =>
  `${getConnectionPaths(connection).dashboard}?${WorkspaceIdSearchParam}=${workspace.id}`;

export const useSetActiveWorkspace = (
  currentWorkspaceId: string | undefined,
) => {
  const { connection } = usePrgl();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const setWorkspace = useCallback(
    (w: Pick<Workspace, "id"> | undefined) => {
      if (!w) {
        searchParams.delete(WorkspaceIdSearchParam);
        setSearchParams(searchParams);
        return;
      }
      if (
        w.id ===
        (searchParams.get(WorkspaceIdSearchParam) ?? currentWorkspaceId)
      ) {
        return;
      }
      const path = getWorkspacePath(connection, w);

      void navigate(path);
    },
    [connection, currentWorkspaceId, navigate, searchParams, setSearchParams],
  );

  return { setWorkspace };
};

/**
 * The purpose of this is to ensure that we reuse sync'd workspaces
 */
export const useWorkspacesSync = (dbs: DBS, connection_id: string) => {
  const { data: unsortedWorkspaces = [] } = dbs.workspaces.useSync!(
    { connection_id, deleted: false },
    { handlesOnData: true },
  );
  return unsortedWorkspaces;
};
