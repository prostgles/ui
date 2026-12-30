import {
  getActionValueKey,
  type ActionButtonState,
  type ActionColumnParams,
} from "@common/actionColumn";
import {
  getFunctionActionValue,
  getFunctionActionValueKey,
  getFunctionOptions,
  isJobTableAction,
} from "@common/functionOptions";
import { resolveActionFunction } from "@common/resolveActionFunction";
import {
  getJobActionValue,
  getJobControlLabel,
  getJobControlForStatus,
  type JobActionRow,
} from "@common/jobAction";
import { ROW_ACTIONS_COLUMN } from "prostgles-client";
import {
  getJobControls,
  type AnyObject,
  type DBSchemaTable,
  type ServerFunctionHandler,
} from "prostgles-types";
import { getPreferredJobMethodName } from "../../../ActionPopup/getLinkedJobControls";

export const getActionButtonState = ({
  methods,
  table,
  params,
  row,
  queryRow,
  stateKey,
  stored,
}: {
  methods: ServerFunctionHandler;
  table: DBSchemaTable;
  params: ActionColumnParams;
  row: AnyObject | undefined;
  queryRow: AnyObject;
  stateKey: string;
  stored?: { columnName: string; details: string | undefined };
}) => {
  const {
    method: publishedMethod,
    action,
    error,
    runImmediately,
    mustConfirm,
    jobControls,
  } = getActionButtonOptions(methods, table, params);
  const allowedActions = queryRow[ROW_ACTIONS_COLUMN] as string[] | undefined;
  const matchesLookup =
    !action || !!allowedActions?.includes(action.methodName);
  if (!matchesLookup && !stored) {
    return;
  }
  const onJobsTable = !!jobControls;
  const jobRow: Partial<JobActionRow> | undefined =
    onJobsTable ? row : undefined;
  const control =
    jobRow?.status && jobControls ?
      getJobControlForStatus(jobControls, jobRow.status)
    : undefined;
  const operation = control?.operation;
  if (onJobsTable && !control) {
    return;
  }
  const method = control?.method ?? publishedMethod;
  const job = publishedMethod?.jobControl;
  if (
    !onJobsTable &&
    job &&
    getPreferredJobMethodName(methods, job, allowedActions) !==
      params.methodName
  ) {
    return;
  }
  const functionOptions = getFunctionOptions(publishedMethod);
  if (
    onJobsTable &&
    functionOptions?.action.conditions?.length &&
    !queryRow[getFunctionActionValueKey(stateKey)]
  ) {
    return;
  }
  const stateValue = queryRow[getActionValueKey(stateKey)] as
    string | undefined;
  const functionAction = getFunctionActionValue(
    publishedMethod,
    queryRow,
    stateKey,
  );
  const executionValues = {
    text: action?.lookup.showInRowCard?.actionLabel,
    color: action?.lookup.showInRowCard?.actionColor,
    ...functionAction,
    ...(operation && {
      text: getJobControlLabel(
        operation,
        functionOptions?.action.job,
        functionAction.confirmationText,
      ),
    }),
    ...(operation === "cancel" && { color: "danger", variant: "faded" }),
    ...params.defaultValue,
    ...(stateValue ? { disabledInfo: undefined, isLoading: undefined } : {}),
    ...(stateValue ? (JSON.parse(stateValue) as ActionButtonState) : {}),
  } satisfies ActionButtonState;
  if (operation === "startOrRetry") {
    executionValues.color ??= "warn";
  }
  const jobOptions = onJobsTable ? undefined : functionOptions?.action.job;
  const actionText = executionValues.text ?? jobOptions?.jobName;
  const jobRecord = { row, queryRow };
  const jobExecutionValues = getJobActionValue(jobOptions, jobRecord);
  const { cardPlacement: defaultJobPlacement, ...jobStatusValues } =
    getJobActionValue(jobOptions, jobRecord, "startOrRetry");
  const values = {
    ...executionValues,
    ...jobStatusValues,
    color:
      jobStatusValues.warningCount ?
        jobStatusValues.color
      : (executionValues.color ?? jobStatusValues.color),
    text: actionText,
    disabledInfo:
      jobExecutionValues.disabledInfo || executionValues.disabledInfo,
  };
  const disabledInfo =
    error ? error
    : !row ? "Actions require an individual row"
    : values.disabledInfo || undefined;
  const canOpenJobDetails =
    jobOptions?.sourceRow &&
    !error &&
    !!row?.[jobOptions.sourceRow.jobIdColumn];
  return {
    params,
    stateKey,
    actionName:
      params.defaultValue?.text ??
      functionOptions?.title ??
      action?.lookup.showInRowCard?.actionLabel ??
      functionOptions?.action.defaultValue?.text ??
      jobOptions?.jobName ??
      params.methodName,
    method,
    action,
    row,
    queryRow,
    values,
    defaultJobPlacement,
    popupButton: executionValues,
    text: values.text ?? (method ? params.methodName : "Action unavailable"),
    disabledInfo,
    buttonDisabledInfo: canOpenJobDetails ? undefined : disabledInfo,
    matchesLookup,
    stored,
    openPopup: control ? control.hasParams : !runImmediately,
    confirmOperation:
      mustConfirm && !control?.hasParams ? operation : undefined,
  };
};

export const getActionButtonOptions = (
  methods: ServerFunctionHandler,
  table: DBSchemaTable,
  params: ActionColumnParams,
) => {
  const resolved = resolveActionFunction(methods, table, params);
  const options = getFunctionOptions(resolved.method);
  const jobControls =
    resolved.method && isJobTableAction(params, methods, table.name) ?
      getJobControls({ method: resolved.method, target: "run" })
    : undefined;
  const runImmediatelyDisabledInfo =
    !resolved.action ? "Select a function"
    : options?.opensJob ? "Job buttons open their details"
    : resolved.hasAdditionalInputs ? "This function has additional inputs"
    : undefined;
  return {
    ...resolved,
    jobControls,
    mustConfirm: params.mustConfirm ?? options?.action.mustConfirm ?? false,
    runImmediatelyDisabledInfo,
    runImmediately:
      !runImmediatelyDisabledInfo &&
      (params.runImmediately ?? options?.action.runImmediately ?? false),
  };
};
