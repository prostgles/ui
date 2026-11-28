import { getFunctionOptions } from "@common/functionOptions";
import type {
  AuditTableRow,
  ClientServerFunction,
  ServerFunctionHandler,
} from "prostgles-types";

export const getAuditExecutionName = (
  { execution_context }: Partial<Pick<AuditTableRow, "execution_context">>,
  methods?: ServerFunctionHandler,
) => {
  const jobName = execution_context?.job?.name;
  const firstInvocation = execution_context?.invocations[0];
  const functionName =
    firstInvocation?.type === "function" ?
      firstInvocation.functionName
    : undefined;
  const functionOrJobName = functionName ?? jobName;
  if (!functionOrJobName) {
    return;
  }
  if (!methods) {
    return functionOrJobName;
  }
  const directLabel = getFunctionLabel(methods[functionOrJobName]);
  if (functionName && directLabel) {
    return directLabel;
  }

  /* Job runs record the job name even when its control function has a different name. */
  const operation =
    firstInvocation?.type === "jobControl" ?
      firstInvocation.operation
    : "startOrRetry";

  for (const method of Object.values(methods)) {
    const control = method.jobControl;
    if (
      control?.jobName === functionOrJobName &&
      control.operations[operation]
    ) {
      const label = getFunctionLabel(method);
      if (label) {
        return label;
      }
    }
  }
  return directLabel ?? functionOrJobName;
};

const getFunctionLabel = (method: ClientServerFunction | undefined) => {
  const options = getFunctionOptions(method);
  const buttonText = options?.action.defaultValue?.text?.trim();
  if (method?.jobControl && buttonText) return buttonText;
  return options?.title?.trim() || buttonText || undefined;
};
