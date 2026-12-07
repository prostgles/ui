import type { JobDisplay } from "@common/managedTableSchema";
import type {
  JobContext,
  JobDefinition,
  ParamsSchema,
  RowTrigger,
} from "prostgles-server";
import type { DBSchema } from "prostgles-types";
import type { ProstglesContext } from "../../schemaConfig";

/** Bind to the database schema and the keys of the configured workflow registry. */
export const createWorkflowJobDefiner =
  <Schema extends DBSchema, WorkflowKey extends string>() =>
  <
    const Trigger extends JobDefinition<Schema>["trigger"],
    const Params extends ParamsSchema = {},
  >({
    workflow,
    ...job
  }: Omit<JobDefinition, "trigger" | "retention" | "params" | "run" | "runAs"> &
    (Trigger extends { type: "row" } ? { retention?: never }
    : Pick<JobDefinition<void, undefined>, "retention">) & {
      trigger: Trigger;
      params?: Params;
      display?: Partial<JobDisplay>;
      workflow: {
        key: WorkflowKey;
        autoApproveAllTools?: boolean;
        getInput: (
          ctx: Pick<
            JobContext<Schema, WorkflowTable<Schema, Trigger>, Params>,
            "row" | "params" | "run"
          >,
        ) => Record<string, unknown>;
      };
    }) => {
    const runAs: JobDefinition["runAs"] =
      job.trigger.type === "schedule" ? "system" : "user";
    return {
      ...job,
      workflowKey: workflow.key,
      runAs,
      run: async (
        ctx: JobContext<
          Schema,
          WorkflowTable<Schema, Trigger>,
          Params,
          Pick<ProstglesContext, "startAgenticWorkflow">
        >,
      ) => {
        await ctx.context.startAgenticWorkflow(
          workflow.key,
          workflow.getInput(ctx),
          {
            signal: ctx.signal,
            autoApproveAllTools: workflow.autoApproveAllTools,
            onProgress: (percent, message) =>
              ctx.progressWithMessage(percent, 100, message),
          },
        );
      },
    };
  };

type WorkflowTable<Schema, Trigger> =
  Trigger extends RowTrigger<Schema, infer Table> ? Table : undefined;
