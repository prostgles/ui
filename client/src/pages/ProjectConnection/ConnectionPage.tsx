import { CONNECTION_UUID_PATTERN } from "@common/constants";
import { type CONNECTION_PAGES, getConnectionPaths } from "@common/utils";
import Loading from "@components/Loader/Loading";
import { omitKeys } from "prostgles-types";
import React, { useEffect, useMemo } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import type { AppContextProps } from "../../App";
import { NewConnection } from "../NewConnection/NewConnectionForm";
import { ProjectConnection } from "./ProjectConnection";
import { ProjectConnectionError } from "./ProjectConnectionError";

type ConnectionPageProps = {
  page: keyof typeof CONNECTION_PAGES;
  prglState: AppContextProps;
};

export const ConnectionPage = (props: ConnectionPageProps) => {
  const { connectionSlug = "" } = useParams<"connectionSlug">();
  const { data, error, isLoading } = props.prglState.dbs.connections.useFindOne(
    CONNECTION_UUID_PATTERN.test(connectionSlug) ?
      { id: connectionSlug }
    : { url_path: connectionSlug },
    { select: { id: 1 } },
  );
  const connectionId = data?.id;
  if (!connectionId) {
    if (isLoading) return <Loading className="m-auto" />;
    return (
      <ProjectConnectionError
        prglState={props.prglState}
        projectDb={{ state: "error", errorType: "connNotFound", error }}
      />
    );
  }
  return (
    <ResolvedConnectionPage
      key={connectionId}
      {...props}
      connectionId={connectionId}
      slug={connectionSlug}
    />
  );
};

const ResolvedConnectionPage = ({
  page,
  prglState,
  connectionId,
  slug,
}: ConnectionPageProps & { connectionId: string; slug: string }) => {
  const navigate = useNavigate();
  const { search, hash } = useLocation();
  const { data, isLoading, error } = prglState.dbs.connections.useSubscribeOne(
    { id: connectionId },
    { select: { "*": 1, database_configs: { id: 1 } } },
  );
  const connection = useMemo(
    () => data && omitKeys(data, ["database_configs"]),
    [data],
  );
  useEffect(() => {
    if (connection && slug !== connection.url_path) {
      void navigate(getConnectionPaths(connection)[page] + search + hash, {
        replace: true,
      });
    }
  }, [connection, hash, navigate, page, search, slug]);
  if (isLoading) return <Loading className="m-auto" />;
  if (!connection) {
    return (
      <ProjectConnectionError
        prglState={prglState}
        projectDb={{ state: "error", errorType: "connNotFound", error }}
      />
    );
  }
  if (page === "edit") {
    return (
      <NewConnection
        initialConnection={connection}
        db={undefined}
        prglState={prglState}
        showTitle={true}
        sql={undefined}
      />
    );
  }
  const databaseId = data?.database_configs[0]?.id;
  if (!databaseId) {
    return (
      <ProjectConnectionError
        prglState={prglState}
        projectDb={{
          state: "error",
          errorType: "databaseConfigNotFound",
          error: `Could not find database config for connection ${connection.name}`,
        }}
      />
    );
  }
  return (
    <ProjectConnection
      prglState={prglState}
      connection={connection}
      databaseId={databaseId}
      showConnectionConfig={page === "config"}
    />
  );
};
