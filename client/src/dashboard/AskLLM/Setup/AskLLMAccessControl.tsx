import Btn from "@components/Btn";
import { Select } from "@components/Select/Select";
import { FlexCol } from "@components/Flex";
import FormField from "@components/FormField/FormField";
import PopupMenu from "@components/PopupMenu";
import { SwitchToggle } from "@components/SwitchToggle";
import { mdiAssistant } from "@mdi/js";
import React from "react";
import { SectionHeader } from "../../AccessControl/AccessControlRuleEditor";
import type { ValidEditedAccessRuleState } from "../../AccessControl/useEditedAccessRule";
import { useLLMSetup } from "./LLMSetupProvider";
import { SetupLLMCredentials } from "./SetupLLMCredentials";
import { McpToolGrantSelect } from "./McpToolGrantSelect";

export const AskLLMAccessControl = ({
  editedRule,
  connectionId,
}: {
  editedRule: ValidEditedAccessRuleState | undefined;
  connectionId: string;
}) => {
  const rule = editedRule?.newRule ?? editedRule?.rule;
  const state = useLLMSetup();
  const { credentials, prompts } = state;
  const isAllowed = Boolean(rule?.access_control_llm_credentials?.length);
  const budget = rule?.llm_budget;

  return (
    <FlexCol>
      <SectionHeader icon={mdiAssistant}>AI Assistant</SectionHeader>
      <FlexCol className={"pl-2"}>
        <PopupMenu
          positioning="center"
          title="Allow chatting with AI assistant"
          onClickClose={false}
          clickCatchStyle={{ opacity: 1 }}
          contentClassName="flex-col p-2 gap-1"
          data-command="AskLLMAccessControl"
          button={
            <SwitchToggle
              label={"Allow chatting with AI assistant"}
              checked={isAllowed}
              onChange={(_checked) => {}}
            />
          }
          footerButtons={
            !credentials?.length ?
              undefined
            : [
                {
                  label: "Close",
                  onClickClose: true,
                },
                {
                  label: "Disable",
                  variant: "faded",
                  color: "danger",
                  className: "ml-auto",
                  onClick: () => {
                    editedRule?.onChange({
                      access_control_llm_credentials: [],
                      access_control_llm_prompts: [],
                    });
                  },
                },
                {
                  label: "Done",
                  variant: "filled",
                  color: "action",
                  onClickClose: true,
                },
              ]
          }
        >
          {!credentials?.length && state.state !== "ready" ?
            <SetupLLMCredentials asPopup={false} setupState={state} />
          : <>
              <Select
                label="Allowed credentials"
                multiSelect={true}
                value={
                  rule?.access_control_llm_credentials?.map(
                    ({ credential_id }) => credential_id,
                  ) ?? []
                }
                fullOptions={
                  credentials?.map(({ id, name, provider_id }) => ({
                    key: id,
                    label: name ?? provider_id,
                    subLabel: provider_id,
                  })) ?? []
                }
                onChange={(credentialIds) =>
                  editedRule?.onChange({
                    access_control_llm_credentials: credentialIds.map(
                      (credential_id) => ({ credential_id }),
                    ),
                  })
                }
              />
              <Select
                label="Allowed chat prompts"
                multiSelect={true}
                value={
                  rule?.access_control_llm_prompts?.map(
                    ({ prompt_id }) => prompt_id,
                  ) ?? []
                }
                fullOptions={
                  prompts?.map(({ id, name }) => ({ key: id, label: name })) ??
                  []
                }
                onChange={(promptIds) =>
                  editedRule?.onChange({
                    access_control_llm_prompts: promptIds.map((prompt_id) => ({
                      prompt_id,
                    })),
                  })
                }
              />
              <McpToolGrantSelect
                connectionId={connectionId}
                grants={rule?.access_control_mcp_tools ?? []}
                onChange={(access_control_mcp_tools) =>
                  editedRule?.onChange({ access_control_mcp_tools })
                }
              />
              <Btn
                data-command="AskLLMAccessControl.AllowAll"
                onClick={() =>
                  editedRule?.onChange({
                    access_control_llm_credentials:
                      credentials?.map(({ id }) => ({ credential_id: id })) ??
                      [],
                    access_control_llm_prompts:
                      prompts?.map(({ id }) => ({ prompt_id: id })) ?? [],
                  })
                }
              >
                Allow all credentials and prompts
              </Btn>
              <FormField
                type="number"
                label="Spending limit (USD)"
                data-command="AskLLMAccessControl.budgetUsd"
                placeholder="Unlimited"
                inputProps={{ min: 0, step: "any" }}
                value={budget?.amount_usd}
                onInput={({ currentTarget }) =>
                  editedRule?.onChange({
                    llm_budget:
                      currentTarget.value ?
                        {
                          amount_usd: currentTarget.valueAsNumber,
                          interval: budget?.interval ?? "1 day",
                        }
                      : null,
                  })
                }
              />
              {budget && (
                <FormField
                  type="text"
                  label="Rolling interval"
                  placeholder="7 days"
                  value={budget.interval}
                  onChange={(interval) =>
                    editedRule?.onChange({
                      llm_budget: { ...budget, interval },
                    })
                  }
                />
              )}
            </>
          }
        </PopupMenu>
      </FlexCol>
    </FlexCol>
  );
};
