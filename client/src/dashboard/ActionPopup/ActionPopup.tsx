import type { ActionButtonState } from "@common/actionColumn";
import {
  getFunctionActionValue,
  getFunctionOptions,
} from "@common/functionOptions";
import {
  getJobActionValue,
  getJobControlForStatus,
  getJobRunActionValue,
  getLinkedJobRun,
  type JobActionValue,
} from "@common/jobAction";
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
import {
  getJobControls,
  getRowActionArgs,
  jobsTableIdColumn,
  type AnyObject,
  type ClientServerFunction,
  type DBSchemaTable,
  type JobControlOperation,
  type RowAction,
} from "prostgles-types";
import React from "react";
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { JobTargetReference } from "../W_Table/ManagedColumn/JobTarget";
import { useFunctionExecution } from "./useFunctionExecution";
import { useManualJobRun } from "./useManualJobRun";
import { JobActionDetails } from "./JobActionDetails";
import { getLinkedJobMethods } from "./getLinkedJobControls";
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
    result: unknown;
    onExecuted: (result: unknown) => void;
  };
  record?: {
    row: AnyObject;
    queryRow: AnyObject;
    table: DBSchemaTable;
    action: RowAction;
    buttonStyle: ReturnType<typeof getFunctionActionValue>;
  };
  onClose: VoidFunction;
}) => {
  const { db, tables, methods } = usePrgl();
  const binding = publishedMethod.jobControl;
  const onJobsTable = binding && record?.table.name === binding.jobsTableName;
  const manual = useManualJobRun(
    record ? undefined : publishedMethod,
    returnedJob?.jobId,
  );
  const onSourceRow = record && binding?.sourceRow?.table === record.table.name;
  const linkedJob =
    onSourceRow ? getLinkedJobRun(binding, record.queryRow) : undefined;
  /* A status change selects both the operation and its editable fields. */
  const controlMethods =
    onSourceRow ?
      getLinkedJobMethods(methods, binding, record.queryRow[ROW_ACTIONS_COLUMN])
    : (manualControls ?? [publishedMethod]).map((method) => ({
        methodName: undefined,
        method,
      }));
  /* A header has no row yet. Pick one to start the job, then follow the returned run. */
  const pickSourceRow = !record && !!binding?.sourceRow;
  const target =
    pickSourceRow || (onSourceRow && !returnedJob) ? "sourceRow" : "run";
  const controls = controlMethods.flatMap(({ methodName, method }) =>
    getJobControls({ method, target }).map((control) => ({
      ...control,
      methodName,
      publishedMethod: method,
    })),
  );
  const selected =
    getJobControlForStatus(
      controls,
      linkedJob?.status ?? manual?.run?.status,
    ) ?? controls[0];
  const method = selected?.method ?? publishedMethod;
  const operation = selected?.operation;
  const functionOptions = getFunctionOptions(
    selected?.publishedMethod ?? publishedMethod,
  );
  const otherMethod =
    record &&
    selected?.methodName &&
    selected.methodName !== record.action.methodName;
  const recordButton =
    otherMethod ?
      getFunctionActionValue(
        selected.publishedMethod,
        record.queryRow,
        selected.methodName,
      )
    : record?.buttonStyle;
  const buttonStyle = recordButton ?? functionOptions?.action.defaultValue;
  const jobActionValue: JobActionValue =
    onJobsTable ? {}
    : record ?
      getJobActionValue(
        functionOptions?.action.job,
        record,
        operation,
        recordButton?.confirmationText,
      )
    : getJobRunActionValue(functionOptions?.action.job, manual?.run, operation);
  const actionButtonText = jobActionValue.text ?? buttonStyle?.text ?? "Run";
  const fixedArgs = {
    ...(manual ? { jobId: manual.jobId }
    : returnedJob ? { jobId: returnedJob.jobId }
    : record ? getRowActionArgs(record)
    : {}),
    /* A status change can switch a form with pending edits to cancel. */
    ...(binding && !selected?.hasParams && { params: undefined }),
  };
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
    method,
    fixedArgs,
    tables,
    onJobsTable ? onClose : (manual?.onExecuted ?? returnedJob?.onExecuted),
  );
  const completed =
    execution.status === "success" && (!binding || pickSourceRow) ?
      execution
    : undefined;
  const { markdownContent, job, outputError } = getFunctionOutput(
    pickSourceRow ? "jobId" : functionOptions?.output,
    completed,
    tables,
  );
  const { control, error: controlError } = useReturnedJobControl(job);
  if (job && control) {
    return (
      <ActionPopup
        key={job.jobId}
        {...control}
        anchorEl={anchorEl}
        anchorXY={anchorXY}
        returnedJob={{
          jobId: job.jobId,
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
    (!otherMethod && disabledInfo) ||
    buttonStyle?.disabledInfo ||
    manual?.disabledInfo ||
    (manual && jobActionValue.disabledInfo);
  const showActionButton =
    !hideForm &&
    !jobActionValue.disabledInfo &&
    !(otherMethod && buttonStyle?.disabledInfo);
  const showInputs = binding ? showActionButton : !hideForm;
  const { row = {}, table } = record ?? {};
  const jobIdColumn =
    onJobsTable ? jobsTableIdColumn : binding?.sourceRow?.jobIdColumn;
  const jobIdValue: unknown =
    record && jobIdColumn ? row[jobIdColumn] : (job?.jobId ?? manual?.jobId);
  const jobId = typeof jobIdValue === "string" ? jobIdValue : undefined;
  const description = details ?? method.description;
  const tableInfo = tables.find(({ name }) => name === table?.name);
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
      {showInputs && !!editableArgNames.length && (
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
        jobId={jobId}
        workflowKey={functionOptions?.workflowKey}
        emptyMessage={
          outputError ??
          manual?.emptyMessage ??
          (description ? undefined : "Job has not started")
        }
        selectRun={manual?.selectRun}
        controls={!job && actionButton}
        renderFallback={renderResult}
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
