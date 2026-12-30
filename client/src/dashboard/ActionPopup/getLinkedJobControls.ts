import {
  getRowActions,
  type DBSchemaTable,
  type JobControlBinding,
  type ServerFunctionHandler,
} from "prostgles-types";

/* Offer one button per linked job, preferring the control that can start it. */
export const getRowActionChoices = (
  methods: ServerFunctionHandler,
  table: DBSchemaTable,
) => {
  const actions = getRowActions(methods, table);
  const methodNames = actions.map(({ methodName }) => methodName);
  return actions.filter(({ methodName }) => {
    const job = methods[methodName]?.jobControl;
    return (
      job?.sourceRow?.table !== table.name ||
      getPreferredJobMethodName(methods, job, methodNames) === methodName
    );
  });
};

export const getPreferredJobMethodName = (
  methods: ServerFunctionHandler,
  job: JobControlBinding,
  allowedActions: string[] | undefined,
) => {
  const linked = getLinkedJobMethods(methods, job, allowedActions);
  const preferred =
    linked.find(({ method }) => method.jobControl?.operations.startOrRetry) ??
    linked[0];
  return preferred?.methodName;
};

export const getLinkedJobMethods = (
  methods: ServerFunctionHandler,
  job: JobControlBinding,
  allowedActions: string[] | undefined,
) =>
  (allowedActions ?? []).flatMap((methodName) => {
    const method = methods[methodName];
    if (method?.jobControl?.jobName !== job.jobName) {
      return [];
    }
    return [{ methodName, method }];
  });
