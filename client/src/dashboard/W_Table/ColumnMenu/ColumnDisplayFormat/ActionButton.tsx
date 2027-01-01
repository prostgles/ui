import { getFunctionOptions } from "@common/functionOptions";
import Btn from "@components/Btn";
import { SvgIcon } from "@components/SvgIcon";
import { mdiInformationOutline } from "@mdi/js";
import {
  getRowActionArgs,
  jobsTableIdColumn,
  type ClientServerFunction,
  type DBSchemaTable,
} from "prostgles-types";
import React, { useState } from "react";
import { ActionPopup } from "../../../ActionPopup/ActionPopup";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import { RowActionPopup } from "../../../ActionPopup/RowActionPopup";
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
  const warningCount = state?.values.warningCount;
  const title =
    warningCount ?
      `${text} · ${warningCount} warning${warningCount === 1 ? "" : "s"}`
    : text;
  const icon =
    warningCount ? "AlertOutline" : (
      values.icon || (compactJob ? "CheckCircleOutline" : undefined)
    );
  const isIconOnly =
    !!compactJob ||
    (!!icon &&
      (values.variant === "icon" || (!tableAction && values.text === "")));
  const matchesLookup = state?.matchesLookup ?? true;
  const record =
    action && row && queryRow && tableAction ?
      { row, table: tableAction.table, action }
    : undefined;
  const openPopup =
    state?.openPopup ??
    (!functionOptions?.action.runImmediately ||
      functionOptions.opensJob ||
      !!Object.keys(method?.inputSchema ?? {}).length);
  const confirmOperation = state?.confirmOperation;
  return (
    <div
      className="flex-row ai-center gap-p5"
      onClick={(event) => event.stopPropagation()}
    >
      {matchesLookup && (
        <Btn
          key={
            confirmOperation ?
              JSON.stringify([row?.[jobsTableIdColumn], confirmOperation])
            : undefined
          }
          clickConfirmation={
            confirmOperation ?
              {
                message: `${text} (${state.actionName})?`,
                buttonText: "Confirm",
                color: confirmOperation === "cancel" ? "danger" : "action",
              }
            : undefined
          }
          size={tableAction ? "small" : undefined}
          color={values.color ?? "action"}
          variant={values.variant ?? (compactJob ? "text" : "filled")}
          loading={values.isLoading ? "allow-clicking" : false}
          title={title}
          aria-label={isIconOnly || warningCount ? title : undefined}
          iconNode={icon ? <SvgIcon icon={icon} size="button" /> : undefined}
          disabledInfo={state ? state.buttonDisabledInfo : values.disabledInfo}
          onClickPromiseMode="noTickIcon"
          onClickPromise={async (event) => {
            if (!method || (tableAction && !record)) return;
            if (!openPopup) {
              await method.run(record && getRowActionArgs(record));
            } else if (tableAction && state) {
              const { x, bottom } = event.currentTarget.getBoundingClientRect();
              openRowPopup((onClose) => (
                <RowActionPopup
                  type="run"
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
          {warningCount ?
            isIconOnly ?
              warningCount
            : `${text} (${warningCount})`
          : isIconOnly ?
            undefined
          : tableAction ?
            (state?.values.text ?? (values.icon ? undefined : text))
          : text}
        </Btn>
      )}
      {triggerButton && matchesLookup && method && !tableAction && (
        <ActionPopup
          anchorEl={triggerButton}
          title={text}
          disabledInfo={values.disabledInfo}
          method={method}
          onClose={() => setTriggerButton(undefined)}
        />
      )}
      {tableAction && stored && row && !method?.jobControl && (
        <Btn
          size="small"
          iconPath={mdiInformationOutline}
          title="Action details"
          onClick={() =>
            openRowPopup((onClose) => (
              <RowActionPopup
                type="details"
                columnName={stored.columnName}
                row={row}
                table={tableAction.table}
                onClose={onClose}
              />
            ))
          }
        />
      )}
    </div>
  );
};
