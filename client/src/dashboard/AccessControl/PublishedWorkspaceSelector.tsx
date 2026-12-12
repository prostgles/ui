import { FlexCol } from "@components/Flex";
import { Select } from "@components/Select/Select";
import { SwitchToggle } from "@components/SwitchToggle";
import { mdiViewQuilt } from "@mdi/js";
import React from "react";
import type { AccessRule } from "./AccessControl";
import { SectionHeader } from "./AccessControlRuleEditor";
import type { PublishedWorkspace } from "./resolveWorkspaceAccess";

type P = {
  workspaces: PublishedWorkspace[];
  dbsPermissions: AccessRule["dbsPermissions"];
  onChange: (change: NonNullable<AccessRule["dbsPermissions"]>) => void;
};

export const PublishedWorkspaceSelector = ({
  workspaces,
  dbsPermissions,
  onChange,
}: P) => {
  const selected = dbsPermissions?.viewPublishedWorkspaces?.workspaceIds ?? [];
  const options = workspaces.map(({ id, name }) => ({ key: id, label: name }));
  for (const key of selected) {
    if (!options.some((option) => option.key === key)) {
      options.push({ key, label: `Unavailable workspace ${key}` });
    }
  }

  return (
    <FlexCol className="PublishedWorkspaceSelector mb-1">
      <SectionHeader icon={mdiViewQuilt} className="mb-p5">
        Workspace access
      </SectionHeader>
      <div className="relative bg-color-0 rounded flex-row gap-2 ml-2 ">
        <SwitchToggle
          variant="col"
          data-command="config.ac.edit.createWorkspaces"
          checked={!!dbsPermissions?.createWorkspaces}
          onChange={(createWorkspaces) => onChange({ createWorkspaces })}
          disabledInfo={
            !workspaces.length && dbsPermissions?.createWorkspaces ?
              "Cannot change if there are no published workspaces"
            : undefined
          }
          label={{
            variant: "normal",
            label: "Create own workspaces",
            info: "Grants the user the ability to create, view and edit own workspaces/dashboards. If disabled then only the published workspaces are accessible to the user",
          }}
        />
        {!!options.length && (
          <Select
            label={{
              label: "Published workspaces",
              info: "Limits access to the tables and views in the chosen workspaces",
            }}
            data-command="config.ac.edit.publishedWorkspaces"
            multiSelect={true}
            fullOptions={options}
            value={selected}
            onChange={(workspaceIds) =>
              onChange({ viewPublishedWorkspaces: { workspaceIds } })
            }
          />
        )}
      </div>
    </FlexCol>
  );
};
