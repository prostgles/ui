import {
  getFunctionActionValue,
  getFunctionOptions,
} from "@common/functionOptions";
import {
  getJobActionValue,
  getJobControlMethods,
  getJobRunActionValue,
  getSingleJobOperation,
} from "@common/jobAction";
import { getActionFunctionArgs } from "@common/resolveActionFunction";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow, FlexRowWrap } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import { JSONBSchema } from "@components/JSONBSchema/JSONBSchema";
import { MarkdownWithPlugins } from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import Popup from "@components/Popup/Popup";
import { SvgIcon } from "@components/SvgIcon";
import { mdiCheck, mdiPlay } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { ROW_ACTIONS_COLUMN } from "prostgles-client";
import type {
  AnyObject,
  ClientServerFunction,
  DBSchemaTable,
} from "prostgles-types";
import React from "react";
import SmartTable from "../SmartTable";
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { useFunctionExecution } from "./useFunctionExecution";
import { useManualJobRun } from "./useManualJobRun";
import { JobActionDetails } from "./JobActionDetails";
import { getJobActionFunctions } from "./getJobActionFunctions";

export const ActionPopup = ({
  anchorEl,
  anchorXY,
  title,
  buttonText,
  disabledInfo,
  details,
  error,
  method: publishedMethod,
  record,
  onClose,
}: {
  anchorEl?: HTMLButtonElement;
  anchorXY?: { x: number; y: number };
  title?: string;
  buttonText?: string;
  disabledInfo?: string;
  details?: string;
  error?: unknown;
  method: ClientServerFunction;
  record?: {
    row: AnyObject;
    queryRow: AnyObject;
    table: DBSchemaTable;
    argName: string;
  };
  onClose: VoidFunction;
}) => {
  const { db, tables, methods, sql } = usePrgl();
  const controls = getJobControlMethods(publishedMethod);
  const manual = useManualJobRun(publishedMethod);
  const manualStatus = manual?.run?.status;
  const method =
    controls.find(({ jobControl }) =>
      manualStatus ?
        jobControl &&
        Object.values(jobControl.operations).some((statuses) =>
          statuses.includes(manualStatus),
        )
      : jobControl?.operations.startOrRetry,
    ) ??
    controls[0] ??
    publishedMethod;
  const operation = getSingleJobOperation(method.jobControl);
  const functionOptions = getFunctionOptions(method);
  const jobActionValue =
    manual ?
      getJobRunActionValue(functionOptions?.action.job, manual.run)
    : getJobActionValue(functionOptions?.action.job, record?.queryRow ?? {});
  const buttonStyle = functionOptions?.action.defaultValue;
  const actionButtonText =
    jobActionValue.text ?? buttonText ?? buttonStyle?.text ?? "Run";
  const fixedArgs =
    manual ? manual.getFixedArgs(method)
    : record ?
      getActionFunctionArgs(method, record.argName, record.row, record.table)
    : {};
  const {
    args,
    setArgs,
    editableSchema,
    editableArgNames,
    showErrors,
    hasErrors,
    isRunning,
    execution,
    run,
  } = useFunctionExecution(method, fixedArgs, manual?.onExecuted);
  const result =
    execution.status === "success" && !method.jobControl ?
      execution.result
    : undefined;
  const showMarkdownResult =
    functionOptions?.renderOutputAsMarkdown && typeof result === "string";
  const runDisabledInfo =
    disabledInfo ||
    manual?.disabledInfo ||
    (manual && jobActionValue.disabledInfo);
  const showActionButton =
    !showMarkdownResult &&
    (!jobActionValue.disabledInfo || jobActionValue.isLoading);
  const description = details ?? method.description;
  const { row = {}, queryRow = {}, table } = record ?? {};
  const jobId =
    method.jobControl?.triggerRowArgName ?
      row[method.jobControl.rowJobIdColumn]
    : manual?.run?.id;
  const tableInfo = tables.find(({ name }) => name === table?.name);
  const recordTitleColumn = tableInfo?.card?.headerColumn;
  const recordTitle = recordTitleColumn ? row[recordTitleColumn] : undefined;
  const recordSubtitle =
    recordTitle != null && recordTitle !== "" ? String(recordTitle)
    : tableInfo ?
      getTableRowIdentityColumns(tableInfo)
        .map(({ name }) => row[name])
        .filter((value) => value != null)
        .join(" · ")
    : undefined;
  const outputTableName = functionOptions?.outputTable;
  const outputTable = tables.find(({ name }) => name === outputTableName);
  const jobActions =
    method.jobControl && table ?
      getJobActionFunctions(
        methods,
        table,
        method.jobControl,
        queryRow[ROW_ACTIONS_COLUMN],
      )
    : [];

  return (
    <Popup
      data-command="ActionPopup"
      title={title ?? functionOptions?.title ?? actionButtonText}
      subTitle={recordSubtitle}
      onClose={onClose}
      anchorEl={anchorEl}
      anchorXY={anchorXY}
      positioning="beneath-left"
      rootStyle={{ width: "min(600px, calc(100vw - 2em))" }}
      showFullscreenToggle={{
        defaultValue: false,
        getContentStyle: (fullscreen) => ({
          maxHeight: fullscreen ? "none" : "calc(100vh - 12em)",
        }),
      }}
      contentClassName="p-1 ta-left"
      footer={
        <FlexRowWrap className="jc-end w-full">
          <Btn onClick={onClose} className="mr-auto">
            {(
              method.jobControl ||
              execution.status === "success" ||
              actionButtonText === "Cancel"
            ) ?
              "Close"
            : "Cancel"}
          </Btn>
          {jobActions.map(({ methodName, argName, method: controlMethod }) => {
            const controlOperation = getSingleJobOperation(
              controlMethod.jobControl,
            );
            if (
              !table ||
              (methods[methodName] === publishedMethod &&
                controlOperation === operation)
            )
              return null;
            const values = getFunctionActionValue(
              controlMethod,
              queryRow,
              methodName,
            );
            if (values.disabledInfo) return null;
            return (
              <Btn
                key={`${methodName}-${controlOperation}`}
                color={
                  values.color ??
                  (controlOperation === "cancel" ? "danger" : "action")
                }
                variant={values.variant ?? "filled"}
                loading={values.isLoading}
                onClickPromise={async () => {
                  await controlMethod.run(
                    getActionFunctionArgs(controlMethod, argName, row, table),
                  );
                }}
              >
                {values.text ?? methodName}
              </Btn>
            );
          })}
          {showActionButton && (
            <Btn
              iconPath={buttonStyle?.icon ? undefined : mdiPlay}
              iconNode={
                buttonStyle?.icon ?
                  <SvgIcon icon={buttonStyle.icon} size={16} />
                : undefined
              }
              color={
                jobActionValue.color ??
                buttonStyle?.color ??
                (operation === "cancel" ? "danger" : "action")
              }
              variant={buttonStyle?.variant ?? "filled"}
              loading={isRunning || jobActionValue.isLoading}
              disabledInfo={
                runDisabledInfo ? runDisabledInfo
                : hasErrors && showErrors ?
                  "Complete the required fields"
                : undefined
              }
              onClick={run}
            >
              {actionButtonText}
            </Btn>
          )}
        </FlexRowWrap>
      }
    >
      <FlexCol className="gap-1 min-w-0">
        <ErrorComponent error={error ?? manual?.error} findMsg={true} />
        {!showMarkdownResult && description && (
          <MarkdownWithPlugins content={description} />
        )}
        {manual?.selectRun}
        {method.jobControl && (table || manual) && (
          <JobActionDetails
            tableName={method.jobControl.jobsTableName}
            jobId={typeof jobId === "string" ? jobId : undefined}
            workflowName={functionOptions?.workflowName}
            emptyMessage={manual?.emptyMessage}
          />
        )}
        {!showMarkdownResult && !!editableArgNames.length && (
          <fieldset
            className="b-unset m-0 p-0 min-w-0"
            disabled={isRunning}
            aria-busy={isRunning}
          >
            <JSONBSchema
              autofillLookups
              schema={editableSchema}
              value={args}
              onChange={(value) => setArgs(value)}
              db={db}
              tables={tables}
              allowIncomplete={true}
              debounceInputs={false}
              showErrors={showErrors}
              schemaStyles={editableArgNames.map((name) => ({
                path: [name],
                style: { width: "100%" },
              }))}
            />
          </fieldset>
        )}
        {execution.status === "error" && (
          <ErrorComponent error={execution.error} findMsg={true} />
        )}
        {showMarkdownResult && (
          <MarkdownWithPlugins
            role="status"
            aria-label="Action result"
            content={result}
          />
        )}
        {execution.status === "success" && !showMarkdownResult && !manual && (
          <>
            <FlexRow role="status" className="text-green">
              <Icon path={mdiCheck} />
              {method.jobControl ? "Job request submitted" : "Action completed"}
            </FlexRow>
            {outputTableName && !outputTable && (
              <ErrorComponent
                error={`Results table (${outputTableName}) missing or not allowed`}
              />
            )}
            {outputTable ?
              <div style={{ height: "350px" }}>
                <SmartTable
                  title=""
                  db={db}
                  sql={sql}
                  methods={methods}
                  tableName={outputTable.name}
                  tables={tables}
                  realtime={{}}
                />
              </div>
            : result != null && (
                <details open>
                  <summary className="pointer">Result</summary>
                  <pre
                    aria-label="Action result"
                    className="m-0 mt-p5 p-1 bg-color-2 rounded o-auto"
                    style={{
                      maxHeight: "300px",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {JSON.stringify(result, null, 2)}
                  </pre>
                </details>
              )
            }
          </>
        )}
      </FlexCol>
    </Popup>
  );
};
