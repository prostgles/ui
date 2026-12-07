import type { JobDisplay } from "@common/managedTableSchema";
import type {
  JobContext,
  JobDefinition,
  ParamsSchema,
  RowTrigger,
} from "prostgles-server";
import type { DBSchema } from "prostgles-types";
import type { ProstglesContext } from "../../schemaConfig";

/* Config projects can load a separate copy of the SDK. */
export const workflowJobRunner = Symbol.for("@prostgles/app/workflowJobRunner");
export type WorkflowJobRunner = { readonly [workflowJobRunner]: true };
const workflowJobMarker: WorkflowJobRunner = { [workflowJobRunner]: true };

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
    const workflowKey = workflow.key;
    const run = Object.assign(
      async (
        ctx: JobContext<
          Schema,
          WorkflowTable<Schema, Trigger>,
          Params,
          Pick<ProstglesContext, "startAgenticWorkflow">
        >,
      ): Promise<void> => {
        await ctx.context.startAgenticWorkflow(
          workflowKey,
          workflow.getInput(ctx),
          {
            [workflowJobRunner]: run,
            signal: ctx.signal,
            autoApproveAllTools: workflow.autoApproveAllTools,
            onProgress: (percent, message) =>
              ctx.progressWithMessage(percent, 100, message),
          },
        );
      },
      workflowJobMarker,
    );
    return { ...job, workflowKey, runAs, run };
  };

type WorkflowTable<Schema, Trigger> =
  Trigger extends RowTrigger<Schema, infer Table> ? Table : undefined;
