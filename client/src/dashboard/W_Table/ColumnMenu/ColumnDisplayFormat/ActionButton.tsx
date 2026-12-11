import { getFunctionOptions } from "@common/functionOptions";
import { getActionFunctionArgs } from "@common/resolveActionFunction";
import Btn from "@components/Btn";
import { MarkdownWithPlugins } from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import Popup from "@components/Popup/Popup";
import { SvgIcon } from "@components/SvgIcon";
import { mdiInformationOutline } from "@mdi/js";
import type { ClientServerFunction, DBSchemaTable } from "prostgles-types";
import React, { useState } from "react";
import { ActionPopup } from "../../../ActionPopup/ActionPopup";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import { RowActionPopup } from "../../../ActionPopup/RowActionPopup";
import { SavedAgenticWorkflowsAndContainers } from "../../../DashboardMenu/SavedAgenticWorkflowsAndContainers";
import type { getActionButtonState } from "./getActionButtonState";

export const ActionButton = (
  props:
    | { method: ClientServerFunction }
    | {
        state: ReturnType<typeof getActionButtonState>;
        table: DBSchemaTable;
        compactJob?: boolean;
      },
) => {
  const [triggerButton, setTriggerButton] = useState<HTMLButtonElement>();
  const [showDetails, setShowDetails] = useState(false);
  const openRowPopup = useOpenRowPopup();
  const tableAction = "state" in props ? props : undefined;
  const state = tableAction?.state;
  if (tableAction && !state) return null;
  const method = "method" in props ? props.method : state?.method;
  const functionOptions = getFunctionOptions(method);
  const { action, row, queryRow, stored } = state ?? {};
  const values = state?.values ?? functionOptions?.action.defaultValue ?? {};
  const text = state?.text ?? (functionOptions?.title || values.text || "Run");
  const compactJob = tableAction?.compactJob;
  const icon = values.icon || (compactJob ? "CheckCircleOutline" : undefined);
  const isIconOnly =
    !!compactJob || (!tableAction && !!icon && values.text === "");
  const matchesLookup = state?.matchesLookup ?? true;
  const record =
    action && row && queryRow && tableAction ?
      { row, queryRow, table: tableAction.table, argName: action.argName }
    : undefined;
  const runImmediately =
    state?.runImmediately ??
    (functionOptions?.action.runImmediately &&
      !method?.jobControl &&
      !Object.keys(method?.input ?? {}).length);
  return (
    <div
      className="flex-row ai-center gap-p5"
      onClick={(event) => event.stopPropagation()}
    >
      {matchesLookup && (
        <Btn
          size={tableAction ? "small" : undefined}
          color={values.color ?? "action"}
          variant={compactJob ? "text" : (values.variant ?? "filled")}
          loading={values.isLoading ? "allow-clicking" : false}
          title={text}
          aria-label={isIconOnly ? text : undefined}
          iconNode={icon ? <SvgIcon icon={icon} size={16} /> : undefined}
          disabledInfo={state ? state.buttonDisabledInfo : values.disabledInfo}
          onClickPromiseMode="noTickIcon"
          onClickPromise={async (event) => {
            if (!method || (tableAction && !record)) return;
            if (runImmediately) {
              await method.run(
                record ?
                  getActionFunctionArgs(
                    method,
                    record.argName,
                    record.row,
                    record.table,
                  )
                : undefined,
              );
            } else if (tableAction && state) {
              const { x, bottom } = event.currentTarget.getBoundingClientRect();
              openRowPopup((onClose) => (
                <RowActionPopup
                  state={state}
                  table={tableAction.table}
                  anchorXY={{ x, y: bottom }}
                  onClose={onClose}
                />
              ));
            } else {
              setTriggerButton(event.currentTarget);
            }
          }}
        >
          {isIconOnly ?
            undefined
          : tableAction ?
            (state?.values.text ?? (values.icon ? undefined : text))
          : text}
        </Btn>
      )}
      {triggerButton && matchesLookup && method && (!tableAction || record) && (
        <ActionPopup
          key={action && `${action.methodName}:${action.argName}`}
          anchorEl={triggerButton}
          title={text}
          buttonText={state?.buttonText}
          disabledInfo={state?.disabledInfo ?? values.disabledInfo}
          details={stored?.details}
          method={method}
          record={record}
          onClose={() => setTriggerButton(undefined)}
        />
      )}
      {stored && !method?.jobControl && (stored.details || row) && (
        <Btn
          size="small"
          iconPath={mdiInformationOutline}
          title="Action details"
          onClick={() => setShowDetails(true)}
        />
      )}
      {showDetails && stored && (
        <Popup title="Action details" onClose={() => setShowDetails(false)}>
          {stored.details && <MarkdownWithPlugins content={stored.details} />}
          {row && tableAction && (
            <SavedAgenticWorkflowsAndContainers
              filter={{ table: tableAction.table, row }}
              onOpenChat={() => setShowDetails(false)}
            />
          )}
        </Popup>
      )}
    </div>
  );
};
