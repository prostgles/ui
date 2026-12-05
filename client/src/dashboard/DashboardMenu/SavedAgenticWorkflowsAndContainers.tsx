import { canManageBusinessAccess } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import { sliceText } from "@common/utils";
import { useAlert } from "@components/AlertProvider";
import Btn from "@components/Btn";
import Chip from "@components/Chip";
import { Icon } from "@components/Icon/Icon";
import Loading from "@components/Loader/Loading";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";
import {
  SearchList,
  type SearchListItem,
} from "@components/SearchList/SearchList";
import { mdiCubeOutline, mdiPlus } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { defineJoin, type FilterItem, type Select } from "prostgles-types";
import React, { useMemo, useState } from "react";
import { AgenticWorkflowPopup } from "./AgenticWorkflowPopup";
import { DashboardMenuSection } from "./DashboardMenuSection";

export const SavedAgenticWorkflowsAndContainers = () => {
  const { dbs, connectionId, sql, user } = usePrgl();
  const { addAlert } = useAlert();
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<number>();

  const { data: agenticWorkflows } = dbs.agentic_workflows.useSubscribe(
    {
      connection_id: connectionId,
    },
    {
      select: {
        "*": 1,
        agentic_workflow_runs: defineJoin({
          $leftJoin: "agentic_workflow_runs",
          select: {
            state: 1,
            created: 1,
          } satisfies Select<DBSSchema["agentic_workflow_runs"]>,
          filter: {
            state: { "@>": { status: "running" } },
          } satisfies FilterItem<DBSSchema["agentic_workflow_runs"]>,
        }),
      },
      orderBy: [{ key: "created", asc: false }],
    },
  );

  const searchListProps = useMemo(() => {
    const items = (agenticWorkflows || [])
      .filter((w) => w.saved || w.agentic_workflow_runs.length)
      .map(
        ({
          id,
          name,
          definition_data,
          definition_summary,
          definition_override,
          agentic_workflow_runs,
        }) => {
          const dbAccess =
            definition_override?.databaseAccessDefinitions ??
            definition_data.databaseAccessDefinitions;
          return {
            key: id,
            label: name,
            styles: {
              label: {
                whiteSpace: "nowrap",
              },
              subLabel: {
                whiteSpace: "nowrap",
              },
            },
            subLabel: sliceText(definition_summary, 200),
            contentBottom:
              dbAccess?.mode === "custom" ?
                <ScrollFade className="flex-row max-w-full o-auto mt-p5 gap-p5">
                  {Object.keys(dbAccess.tablePermissions).map((tableName) => (
                    <Chip
                      className="f-0"
                      style={{ background: "var(--bg-color-3)" }}
                      key={tableName}
                    >
                      {tableName}
                    </Chip>
                  ))}
                </ScrollFade>
              : null,
            onPress: () => {
              setSelectedWorkflowId(id);
            },
            contentLeft:
              agentic_workflow_runs.length ?
                <Loading sizePx={16} className="mt-p25" />
              : <Icon path={mdiCubeOutline} />,
          } satisfies SearchListItem;
        },
      );
    return {
      items,
    };
  }, [agenticWorkflows]);
  const selectedWorkflow = useMemo(() => {
    return agenticWorkflows?.find((w) => w.id === selectedWorkflowId);
  }, [agenticWorkflows, selectedWorkflowId]);
  return (
    <>
      <DashboardMenuSection
        title="Agentic workflows"
        itemCount={searchListProps.items.length}
        addButton={
          sql &&
          canManageBusinessAccess(user?.type) && (
            <Btn
              title="Create Agentic Workflow"
              iconPath={mdiPlus}
              size="small"
              color="action"
              onClick={() => {
                addAlert({
                  children: (
                    <>
                      Agentic workflows are created through the{" "}
                      <strong>Create workflow</strong> prompt in the AI
                      Assistant chat.
                    </>
                  ),
                });
              }}
            />
          )
        }
      >
        <SearchList
          placeholder="Search agentic workflows"
          data-command="SavedAgenticWorkflowsAndContainers"
          {...searchListProps}
          noResultsContent={null}
          searchEmpty={true}
          style={{
            maxWidth: "600px",
          }}
        />
      </DashboardMenuSection>
      {selectedWorkflow && (
        <AgenticWorkflowPopup
          workflow={selectedWorkflow}
          onClose={() => setSelectedWorkflowId(undefined)}
        />
      )}
    </>
  );
};
