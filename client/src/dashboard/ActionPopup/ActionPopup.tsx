import type { ActionButtonState } from "@common/actionColumn";
import {
  getFunctionActionValue,
  getFunctionOptions,
} from "@common/functionOptions";
import {
  getJobActionValue,
  getJobControlMethods,
  getJobRunActionValue,
  getJobTableActionName,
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
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { JobTargetReference } from "../W_Table/ManagedColumn/JobTarget";
import { useFunctionExecution } from "./useFunctionExecution";
import { useManualJobRun } from "./useManualJobRun";
import { JobActionDetails } from "./JobActionDetails";
import { getJobActionFunctions } from "./getJobActionFunctions";
import { getFunctionOutput } from "./getFunctionOutput";
import { useReturnedJobControl } from "./useReturnedJobControl";

export const ActionPopup = ({
  anchorEl,
  anchorXY,
  title,
  disabledInfo,
  details,
  error,
  method: publishedMethod,
  manualControls,
  record,
  returnedJob,
  onClose,
}: {
  anchorEl?: HTMLButtonElement;
  anchorXY?: { x: number; y: number };
  title?: string;
  disabledInfo?: string;
  details?: string;
  error?: unknown;
  method: ClientServerFunction;
  manualControls?: ClientServerFunction[];
  returnedJob?: {
    jobId: string;
    rowControlName: string | undefined;
    result: unknown;
    onExecuted: (result: unknown) => void;
  };
  record?: {
    row: AnyObject;
    queryRow: AnyObject;
    table: DBSchemaTable;
    argName: string;
    buttonStyle: ReturnType<typeof getFunctionActionValue>;
  };
  onClose: VoidFunction;
}) => {
  const { db, tables, methods } = usePrgl();
  const controls =
    manualControls?.flatMap(getJobControlMethods) ??
    getJobControlMethods(publishedMethod);
  const manual = useManualJobRun(publishedMethod, returnedJob?.jobId);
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
        record,
        operation,
        record.buttonStyle.confirmationText,
      )
    : getJobRunActionValue(functionOptions?.action.job, manual?.run);
  const buttonStyle =
    record?.buttonStyle ?? functionOptions?.action.defaultValue;
  const actionButtonText = jobActionValue.text ?? buttonStyle?.text ?? "Run";
  /* The job ID action locks the link so a replaced run cannot receive this click. */
  const getExecutionMethod = (
    control: ClientServerFunction,
    methodName = returnedJob?.rowControlName,
  ) => {
    if (!returnedJob?.rowControlName) {
      return control;
    }
    const operation = getSingleJobOperation(control.jobControl);
    const action =
      methodName &&
      operation &&
      methods[getJobTableActionName({ methodName, operation })];
    if (!action) {
      throw new Error("Job control is unavailable");
    }
    return action;
  };
  const fixedArgs =
    manual ? manual.getFixedArgs(method)
    : !record ? {}
    : returnedJob ? { jobId: returnedJob.jobId }
    : getActionFunctionArgs(method, record.argName, record.row, record.table);
  const {
    args,
    setArgs,
    editableSchema,
    editableArgNames,
    showErrors,
    hasErrors,
    isRunning,
    execution,
    setResult,
    run,
  } = useFunctionExecution(
    getExecutionMethod(method),
    fixedArgs,
    manual?.onExecuted ?? returnedJob?.onExecuted,
  );
  const completed =
    execution.status === "success" && !method.jobControl ?
      execution
    : undefined;
  const { markdownContent, job, outputError } = getFunctionOutput(
    functionOptions?.output,
    completed,
    tables,
  );
  const {
    control,
    error: controlError,
    rowControlName,
  } = useReturnedJobControl(job);
  if (job && control) {
    return (
      <ActionPopup
        key={job.jobId}
        {...control}
        anchorEl={anchorEl}
        anchorXY={anchorXY}
        returnedJob={{
          jobId: job.jobId,
          rowControlName,
          result: completed?.result,
          onExecuted: setResult,
        }}
        onClose={onClose}
      />
    );
  }
  const showMarkdownResult = markdownContent !== undefined;
  const showResult = completed && !showMarkdownResult;
  const hideForm =
    showMarkdownResult || (functionOptions?.opensJob && !!outputError);
  const runDisabledInfo =
    disabledInfo ||
    buttonStyle?.disabledInfo ||
    manual?.disabledInfo ||
    (manual && jobActionValue.disabledInfo);
  const showActionButton = !hideForm && !jobActionValue.disabledInfo;
  const { row = {}, queryRow = {}, table } = record ?? {};
  const jobId =
    method.jobControl?.triggerRowArgName ?
      (row[method.jobControl.rowJobIdColumn] as string | null)
    : (job?.jobId ?? manual?.jobId);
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
          { iconNode: <SvgIcon icon={buttonStyle.icon} size="button" /> }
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
      {!hideForm && description && (
        <MarkdownWithPlugins content={description} />
      )}
      {!hideForm && !!editableArgNames.length && (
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

  const result =
    !returnedJob ? completed?.result
    : jobId === returnedJob.jobId ? returnedJob.result
    : jobId && { jobId };
  const renderResult = () =>
    result != null && (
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
    );
  const jobsTableName = method.jobControl?.jobsTableName ?? job?.tableName;
  if (jobsTableName) {
    const bounds = anchorEl?.getBoundingClientRect();
    const secondaryControls = jobActions.map(
      ({ methodName, method: controlMethod }) => {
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
          record,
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
              const result = await getExecutionMethod(
                controlMethod,
                methodName,
              ).run(fixedArgs);
              returnedJob?.onExecuted(result);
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
        tableName={jobsTableName}
        jobId={typeof jobId === "string" ? jobId : undefined}
        workflowKey={functionOptions?.workflowKey}
        emptyMessage={
          manual?.emptyMessage ??
          (description ? undefined : "Job has not started")
        }
        selectRun={manual?.selectRun}
        controls={!job && [...secondaryControls, actionButton]}
        renderFallback={job || returnedJob ? renderResult : undefined}
      >
        {job ?
          <ErrorComponent error={controlError} findMsg />
        : inputs}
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
            content={markdownContent}
          />
        )}
        {showResult && (
          <>
            <FlexRow role="status" className="text-green">
              <Icon path={mdiCheck} />
              Action completed
            </FlexRow>
            <ErrorComponent error={outputError} />
            {renderResult()}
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
