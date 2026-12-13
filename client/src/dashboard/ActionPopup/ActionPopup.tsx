import type { ActionButtonState } from "@common/actionColumn";
import {
  getFunctionActionValue,
  getFunctionOptions,
} from "@common/functionOptions";
import {
  getJobActionValue,
  getJobControlMethods,
  getJobRunActionValue,
  getSingleJobOperation,
  type JobActionValue,
} from "@common/jobAction";
import { getActionFunctionArgs } from "@common/resolveActionFunction";
import Btn, { type BtnProps } from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow, FlexRowWrap } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import { JSONBSchema } from "@components/JSONBSchema/JSONBSchema";
import { MarkdownWithPlugins } from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import Popup from "@components/Popup/Popup";
import { SvgIcon } from "@components/SvgIcon";
import { mdiCheck, mdiPlay, mdiReload } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { ROW_ACTIONS_COLUMN } from "prostgles-client";
import type {
  AnyObject,
  ClientServerFunction,
  DBSchemaTable,
  JobControlOperation,
} from "prostgles-types";
import React from "react";
import SmartTable from "../SmartTable";
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { JobTargetReference } from "../W_Table/ManagedColumn/JobTarget";
import { useFunctionExecution } from "./useFunctionExecution";
import { useManualJobRun } from "./useManualJobRun";
import { JobActionDetails } from "./JobActionDetails";
import { getJobActionFunctions } from "./getJobActionFunctions";

export const ActionPopup = ({
  anchorEl,
  anchorXY,
  title,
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
  disabledInfo?: string;
  details?: string;
  error?: unknown;
  method: ClientServerFunction;
  record?: {
    row: AnyObject;
    queryRow: AnyObject;
    table: DBSchemaTable;
    argName: string;
    buttonStyle: ReturnType<typeof getFunctionActionValue>;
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
    record ?
      getJobActionValue(
        functionOptions?.action.job,
        record.queryRow,
        operation,
        record.buttonStyle.confirmationText,
      )
    : getJobRunActionValue(functionOptions?.action.job, manual?.run);
  const buttonStyle =
    record?.buttonStyle ?? functionOptions?.action.defaultValue;
  const actionButtonText = jobActionValue.text ?? buttonStyle?.text ?? "Run";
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
  const showResult =
    execution.status === "success" && !showMarkdownResult && !method.jobControl;
  const runDisabledInfo =
    disabledInfo ||
    manual?.disabledInfo ||
    (manual && jobActionValue.disabledInfo);
  const showActionButton = !showMarkdownResult && !jobActionValue.disabledInfo;
  const { row = {}, queryRow = {}, table } = record ?? {};
  const jobId =
    method.jobControl?.triggerRowArgName ?
      row[method.jobControl.rowJobIdColumn]
    : manual?.run?.id;
  const description = details ?? method.description;
  const tableInfo = tables.find(({ name }) => name === table?.name);
  const jobActions =
    method.jobControl && table ?
      getJobActionFunctions(
        methods,
        table,
        method.jobControl,
        queryRow[ROW_ACTIONS_COLUMN],
      )
    : [];

  const popupTitle = title ?? functionOptions?.title ?? actionButtonText;
  const actionButton = showActionButton && (
    <Btn
      key="primary"
      {...getControlStyle(
        operation,
        buttonStyle,
        jobActionValue,
        buttonStyle?.icon ?
          { iconNode: <SvgIcon icon={buttonStyle.icon} size={16} /> }
        : { iconPath: mdiPlay },
      )}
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
  );
  const inputs = (
    <>
      <ErrorComponent error={error ?? manual?.error} findMsg={true} />
      {!showMarkdownResult && description && (
        <MarkdownWithPlugins content={description} />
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
    </>
  );

  if (method.jobControl) {
    const bounds = anchorEl?.getBoundingClientRect();
    const secondaryControls = jobActions.map(
      ({ methodName, argName, method: controlMethod }) => {
        const controlOperation = getSingleJobOperation(
          controlMethod.jobControl,
        );
        const sameMethod = methods[methodName] === publishedMethod;
        if (!record || (sameMethod && controlOperation === operation)) {
          return null;
        }
        const values =
          sameMethod ?
            record.buttonStyle
          : getFunctionActionValue(controlMethod, queryRow, methodName);
        const control = getJobActionValue(
          getFunctionOptions(controlMethod)?.action.job,
          queryRow,
          controlOperation,
          values.confirmationText,
        );
        if (control.disabledInfo || values.disabledInfo) {
          return null;
        }
        return (
          <Btn
            key={`${methodName}-${controlOperation}`}
            {...getControlStyle(controlOperation, values, control)}
            loading={control.isLoading}
            onClickPromise={async () => {
              await controlMethod.run(
                getActionFunctionArgs(
                  controlMethod,
                  argName,
                  row,
                  record.table,
                ),
              );
            }}
          >
            {control.text ?? values.text ?? methodName}
          </Btn>
        );
      },
    );
    return (
      <JobActionDetails
        key={jobId}
        anchorRect={{
          left: anchorXY?.x ?? bounds?.left ?? 0,
          top: anchorXY?.y ?? bounds?.bottom ?? 0,
        }}
        title={popupTitle}
        subtitle={
          tableInfo && <JobTargetReference table={tableInfo} row={row} />
        }
        icon={buttonStyle?.icon}
        onClose={onClose}
        tableName={method.jobControl.jobsTableName}
        jobId={typeof jobId === "string" ? jobId : undefined}
        workflowKey={functionOptions?.workflowKey}
        emptyMessage={
          manual?.emptyMessage ??
          (description ? undefined : "Job has not started")
        }
        selectRun={manual?.selectRun}
        controls={[...secondaryControls, actionButton]}
      >
        {inputs}
      </JobActionDetails>
    );
  }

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
  return (
    <Popup
      data-command="ActionPopup"
      title={popupTitle}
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
            {execution.status === "success" || actionButtonText === "Cancel" ?
              "Close"
            : "Cancel"}
          </Btn>
          {actionButton}
        </FlexRowWrap>
      }
    >
      <FlexCol className="gap-1 min-w-0">
        {inputs}
        {showMarkdownResult && (
          <MarkdownWithPlugins
            role="status"
            aria-label="Action result"
            content={result}
          />
        )}
        {showResult && (
          <>
            <FlexRow role="status" className="text-green">
              <Icon path={mdiCheck} />
              Action completed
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

const getControlStyle = (
  operation: JobControlOperation | undefined,
  button: ActionButtonState | undefined,
  job: JobActionValue,
  defaultIcon?: Pick<BtnProps, "iconNode" | "iconPath">,
): Pick<BtnProps, "color" | "variant" | "iconNode" | "iconPath"> => {
  if (operation === "cancel") {
    return { color: "danger", variant: "faded" };
  }
  return {
    ...(job.isRetry ? { iconPath: mdiReload } : defaultIcon),
    color: button?.color ?? job.color ?? "action",
    variant: button?.variant ?? "filled",
  };
};
