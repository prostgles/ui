import type {
  FunctionOptionsMap,
  PublishedFunctionOptions,
} from "@common/functionOptions";
import { getJobControlLabel, getJobTableActionName } from "@common/jobAction";
import { jobIdColumn } from "@common/managedTableSchema";
import type { HotReloadConfigOptions } from "@src/ConnectionManager/getHotReloadConfigs";
import type { FunctionDefinitionWithDisplay } from "@src/cli/overrides/defineFunction";
import type { ServerFunctionContext } from "prostgles-server/dist/PublishParser/defineServerFunction";
import { getAllowedJobControlOperations } from "prostgles-server/dist/Jobs/jobControlFunctionUtils";
import { jobControlStatuses } from "prostgles-server/dist/Jobs/JobTypes";
import {
  getCommonFunctionInputFields,
  type FullFilter,
  type JobRecord,
  type JobControlOperation,
} from "prostgles-types";

/* A job ID lookup makes each operation a conditional table action in its original publication group. */
export const getJobTableActions = ({
  jobs,
  functions,
  functionOptions,
}: Pick<HotReloadConfigOptions, "jobs"> & {
  functions: NonNullable<HotReloadConfigOptions["functions"]>;
  functionOptions: FunctionOptionsMap | null | undefined;
}) => {
  const result = { ...functions };
  if (!jobs?.tableName) {
    return result;
  }
  for (const [groupName, group] of Object.entries(functions)) {
    const actions = { ...group.functions };
    for (const [name, method] of Object.entries<FunctionDefinitionWithDisplay>(
      group.functions,
    )) {
      if (!method.jobControl) {
        continue;
      }
      const { jobName, operation: selection } = method.jobControl;
      const trigger = jobs.definitions[jobName]?.trigger;
      const target =
        trigger?.type === "row" && trigger.jobIdColumn ?
          { table: trigger.table, column: trigger.jobIdColumn }
        : undefined;
      const targetJoin = target && {
        table: target.table,
        on: [{ [jobIdColumn]: target.column }],
      };
      const rowInput =
        method.jobControl.triggerRowArgName &&
        getCommonFunctionInputFields(method.input ?? {})[
          method.jobControl.triggerRowArgName
        ];
      const rowFilter =
        typeof rowInput === "object" && rowInput.type === "RowLookup" ?
          rowInput.filter
        : undefined;
      const configured = functionOptions?.[name]?.action;
      const action = { ...method.display?.action, ...configured };
      const chooseOperation = typeof selection !== "string";
      for (const operation of getAllowedJobControlOperations(selection)) {
        const actionName = getJobTableActionName({
          methodName: name,
          operation,
        });
        if (Object.hasOwn(actions, actionName)) {
          throw new Error(`Job action conflicts with function "${actionName}"`);
        }
        const filter = {
          $and: [
            { job_name: jobName },
            { status: { $in: [...jobControlStatuses[operation]] } },
            ...(operation === "cancel" ? [{ cancel_requested: false }] : []),
            ...(targetJoin ?
              [
                {
                  $existsJoined: {
                    path: [targetJoin],
                    filter: rowFilter ?? {},
                  },
                },
              ]
            : []),
          ],
        } satisfies FullFilter<
          Pick<JobRecord, "job_name" | "status" | "cancel_requested">,
          void
        >;
        const labels =
          !chooseOperation || operation === "startOrRetry" ?
            action.job
          : undefined;
        const text = getJobControlLabel(operation, labels);
        const display = {
          jobTableAction: { target: targetJoin },
          action: {
            runImmediately: true,
            defaultValue: {
              ...(operation === "startOrRetry" && { color: "warn" }),
              ...method.display?.action?.defaultValue,
              ...configured?.defaultValue,
              ...(operation === "cancel" && {
                color: "danger",
                variant: "faded",
              }),
              text,
            },
            conditions:
              targetJoin &&
              action.conditions?.map(({ filter, value }) => ({
                filter,
                value: { ...value, text },
              })),
          },
        } satisfies PublishedFunctionOptions;
        const definition: FunctionDefinitionWithDisplay = {
          input: {
            jobId: {
              type: "ValueLookup",
              table: jobs.tableName,
              column: jobIdColumn,
              filter,
            },
          },
          display,
          unrestrictedDbAccess: method.unrestrictedDbAccess,
          run: (
            { jobId }: { jobId: string },
            context: ServerFunctionContext,
          ) => {
            const args = chooseOperation ? { operation } : {};
            if (!target) {
              return method.run({ ...args, jobId }, context);
            }
            return runLinkedControl({ target, method, context, args, jobId });
          },
        };
        actions[actionName] = definition;
      }
    }
    result[groupName] = { ...group, functions: actions };
  }
  return result;
};

/* Lock the link so a concurrent rerun cannot redirect the control to a different run. */
const runLinkedControl = ({
  target,
  method,
  context,
  args,
  jobId,
}: {
  target: { table: string; column: string };
  method: FunctionDefinitionWithDisplay;
  context: ServerFunctionContext;
  args: { operation?: JobControlOperation };
  jobId: string;
}) => {
  const transaction =
    "withClientDbTx" in context ? context.withClientDbTx : context.dbo.tx;
  return transaction(async (dbx) => {
    const row = await dbx[target.table]?.findOne?.(
      { [target.column]: jobId },
      { forUpdate: true },
    );
    if (!row) {
      throw new Error("This job is no longer linked to the target row");
    }
    return method.run(
      { ...args, row },
      { ...context, jobs: context.jobs.withTransaction(dbx) },
    );
  });
};
