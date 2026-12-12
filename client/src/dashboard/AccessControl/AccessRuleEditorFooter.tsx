import { isDefined, isObject, safeStringify } from "prostgles-types";
import React, { useState } from "react";
import { SuccessMessage } from "@components/Animations";
import type { BtnProps } from "@components/Btn";
import { ButtonBar } from "@components/ButtonBar";
import ClickCatch from "@components/ClickCatch";
import type { DBS } from "../Dashboard/DBS";
import { FlexCol } from "@components/Flex";
import ErrorComponent from "@components/ErrorComponent";
import type { ValidEditedAccessRuleState } from "./useEditedAccessRule";
import type { Prgl } from "../../App";

type P = {
  onCancel: VoidFunction;
  dbs: DBS;
  dbsMethods: Prgl["dbsMethods"];
  connectionId: string;
  database_id: number;
  editedRule: ValidEditedAccessRuleState | undefined;
};
export const AccessRuleEditorFooter = (props: P) => {
  const { dbs, onCancel, editedRule } = props;

  const [localError, setLocalError] = useState<string>();
  const [success, setSuccess] = useState("");

  const selectedRuleId =
    editedRule?.type === "edit" ? editedRule.selectedRuleId : undefined;

  if (success) {
    return (
      <ClickCatch style={{ zIndex: 1 }}>
        <SuccessMessage
          message={success}
          className="absolute-centered bg-color-0 rounded"
          style={{ padding: "4em" }}
        />
      </ClickCatch>
    );
  }
  const { ruleWasEdited, ruleErrorMessage } = editedRule ?? {};
  const error = localError || ruleErrorMessage;

  return (
    <FlexCol className="AccessRuleEditorFooter">
      <ErrorComponent
        error={error}
        variant="outlined"
        autoScrollIntoView={false}
      />
      {editedRule && editedRule.type !== "create" && (
        <ButtonBar
          error={localError}
          buttons={(
            [
              {
                children: "Cancel",
                className: "mr-auto",
                variant: "faded",
                "data-command": "config.ac.cancel",
                onClick: onCancel,
              },
              selectedRuleId ?
                ({
                  children: "Remove rule",
                  className: "w-fit",
                  variant: "faded",
                  "data-command": "config.ac.removeRule",
                  color: "danger",
                  clickConfirmation: {
                    color: "danger",
                    message: "Are you sure you want to remove this rule?",
                    buttonText: "Remove rule",
                  },
                  onClickPromise: async () => {
                    try {
                      await dbs.access_control.delete({ id: selectedRuleId });
                      onCancel();
                    } catch (error) {
                      setLocalError(
                        isObject(error) ?
                          safeStringify(error as Error)
                        : String(error),
                      );
                    }
                  },
                } satisfies BtnProps<void>)
              : undefined,
              {
                children: !selectedRuleId ? `Create rule` : `Update rule`,
                variant: "filled",
                color: "action",
                disabledInfo:
                  ruleErrorMessage ||
                  (ruleWasEdited ? undefined : "Nothing to update"),
                "data-command": "config.ac.save",
                onClickPromise: async () => {
                  try {
                    await saveRule(editedRule, props);
                    setLocalError(undefined);

                    setSuccess(
                      !selectedRuleId ? `Rule created!` : `Rule updated!`,
                    );
                    setTimeout(onCancel, 1000);
                  } catch (e) {
                    setLocalError(
                      isObject(e) ? safeStringify(e as Error) : String(e),
                    );
                  }
                },
              } satisfies BtnProps<void>,
            ] as const
          ).filter(isDefined)}
        />
      )}
    </FlexCol>
  );
};

const saveRule = async (
  editedRule: Exclude<ValidEditedAccessRuleState, { type: "create" }>,
  { dbs, dbsMethods, connectionId, database_id }: P,
) => {
  if (editedRule.type === "edit") {
    if (!editedRule.update) {
      return;
    }
    const { updateAccessRule } = dbsMethods;
    if (!updateAccessRule) {
      throw new Error("Cannot update access rule");
    }
    return updateAccessRule(editedRule.update);
  }

  const {
    access_control_user_types,
    access_control_methods,
    access_control_llm_credentials,
    access_control_llm_prompts,
    access_control_mcp_tools,
    ...fields
  } = editedRule.newRule;

  await dbs.access_control.insert({
    ...fields,
    database_id,
    access_control_connections: [{ connection_id: connectionId }],
    ...(access_control_user_types.length && { access_control_user_types }),
    ...(access_control_methods.length && { access_control_methods }),
    ...(access_control_llm_credentials.length && {
      access_control_llm_credentials,
    }),
    ...(access_control_llm_prompts.length && { access_control_llm_prompts }),
    ...(access_control_mcp_tools.length && { access_control_mcp_tools }),
  });
};
