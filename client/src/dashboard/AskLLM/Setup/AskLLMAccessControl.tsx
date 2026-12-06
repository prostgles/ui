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

export const AskLLMAccessControl = ({
  editedRule,
}: {
  editedRule: ValidEditedAccessRuleState | undefined;
}) => {
  const rule = editedRule?.newRule ?? editedRule?.rule;
  const state = useLLMSetup();
  const { credentials, prompts } = state;
  const isAllowed = Boolean(rule?.allowed_credential_ids?.length);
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
                      allowed_credential_ids: [],
                      allowed_prompt_ids: [],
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
                value={rule?.allowed_credential_ids ?? []}
                fullOptions={
                  credentials?.map(({ id, name, provider_id }) => ({
                    key: id,
                    label: name ?? provider_id,
                    subLabel: provider_id,
                  })) ?? []
                }
                onChange={(allowed_credential_ids) =>
                  editedRule?.onChange({ allowed_credential_ids })
                }
              />
              <Select
                label="Allowed chat prompts"
                multiSelect={true}
                value={rule?.allowed_prompt_ids ?? []}
                fullOptions={
                  prompts?.map(({ id, name }) => ({ key: id, label: name })) ??
                  []
                }
                onChange={(allowed_prompt_ids) =>
                  editedRule?.onChange({ allowed_prompt_ids })
                }
              />
              <Btn
                data-command="AskLLMAccessControl.AllowAll"
                onClick={() =>
                  editedRule?.onChange({
                    allowed_credential_ids:
                      credentials?.map(({ id }) => id) ?? [],
                    allowed_prompt_ids: prompts?.map(({ id }) => id) ?? [],
                  })
                }
              >
                Allow all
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
