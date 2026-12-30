import { ActionCaseControls } from "./ActionCaseControls";
import type { UserColumnFormat } from "@common/columnDisplayFormat.schema";
import { FlexCol } from "@components/Flex";
import { Select } from "@components/Select/Select";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type { DBSchemaTable } from "prostgles-types";
import React from "react";
import { getRowActionChoices } from "../../../ActionPopup/getLinkedJobControls";
import { getActionButtonOptions } from "./getActionButtonState";
import { SwitchToggle } from "@components/SwitchToggle";

export type ActionFormat = Extract<UserColumnFormat, { type: "Action" }>;

export const ActionFormatControls = ({
  table,
  value,
  onChange,
}: {
  table: DBSchemaTable;
  value: ActionFormat;
  onChange: (format: ActionFormat) => void;
}) => {
  const { methods } = usePrgl();
  const actions = getRowActionChoices(methods, table);
  const { params } = value;
  const {
    action,
    method,
    jobControls,
    mustConfirm,
    runImmediately,
    runImmediatelyDisabledInfo,
  } = getActionButtonOptions(methods, table, params);
  const update = (patch: Partial<ActionFormat["params"]>) =>
    onChange({ type: "Action", params: { ...params, ...patch } });
  return (
    <FlexCol>
      <Select
        data-command="ActionFormat.function"
        label="Function"
        value={JSON.stringify([
          params.methodName,
          action?.argName ?? params.argName,
        ])}
        fullOptions={actions.map(({ methodName, argName }) => ({
          key: JSON.stringify([methodName, argName]),
          label: `${methodName} (${argName})`,
        }))}
        onChange={(key) => {
          const action = actions.find(
            (a) => JSON.stringify([a.methodName, a.argName]) === key,
          );
          if (action) {
            const { methodName, argName } = action;
            update({
              methodName,
              argName,
              ...(methods[methodName]?.jobControl ?
                { runImmediately: undefined }
              : { mustConfirm: undefined }),
            });
          }
        }}
      />
      {jobControls?.some((control) => !control.hasParams) && (
        <SwitchToggle
          label="Require confirmation"
          checked={mustConfirm}
          onChange={(mustConfirm) => update({ mustConfirm })}
        />
      )}
      {!method?.jobControl && (
        <SwitchToggle
          label="Run without a popup"
          checked={runImmediately}
          disabledInfo={runImmediatelyDisabledInfo}
          onChange={(runImmediately) => update({ runImmediately })}
        />
      )}
      <ActionCaseControls table={table} value={params} onChange={update} />
    </FlexCol>
  );
};
