import { useState } from "react";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type { SearchAllProps } from "../SearchAll";
import { useTablesAndViewsSearchItems } from "./useTablesAndViewsSearchItems";

export const useSearchAllState = ({
  db,
  suggestions,
  tables,
  searchType,
}: SearchAllProps) => {
  const [typesToSearch, setTypesToSearch] = useState<
    ("tables" | "queries" | "actions" | "workflows")[]
  >(["tables", "queries", "actions", "workflows"]);
  const mode = searchType ?? "rows";
  const { dbs, connectionId } = usePrgl();
  const { data: agenticWorkflows } = dbs.agentic_workflows.useSubscribe(
    {
      $and: [
        { connection_id: connectionId },
        {
          $or: [
            { saved: true },
            {
              $existsJoined: {
                agentic_workflow_runs: {
                  state: { "@>": { status: "running" } },
                },
              },
            },
          ],
        },
      ],
    },
    { select: { id: 1, name: 1, tool_use_id: 1, definition_summary: 1 } },
    { skip: mode !== "views and queries" },
  );
  const tablesAndViews = useTablesAndViewsSearchItems({
    db,
    suggestions,
    tables,
  });
  const [tablesToSearch, setTablesToSearch] = useState(
    tablesAndViews.map((t) => t.name),
  );
  const [matchCase, setMatchCase] = useState(false);
  const [loading, setLoading] = useState(false);
  const [currentSearchedTable, setCurrentSearchedTable] = useState<string>();

  return {
    agenticWorkflows,
    tablesAndViews,
    tablesToSearch,
    setTablesToSearch,
    typesToSearch,
    setTypesToSearch,
    mode,
    matchCase,
    setMatchCase,
    loading,
    setLoading,
    currentSearchedTable,
    setCurrentSearchedTable,
  };
};

export type SearchAllState = ReturnType<typeof useSearchAllState>;
