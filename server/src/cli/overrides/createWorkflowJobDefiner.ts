import type { JobDisplay } from "@common/managedTableSchema";
import type {
  JobContext,
  JobDefinition,
  ParamsSchema,
  ScheduleTrigger,
} from "prostgles-server";
import type { DBSchema } from "prostgles-types";
import type { JobTableName } from "./createJobDefiner";
import type { ProstglesContext } from "../../schemaConfig";
import type { WorkflowExecution } from "../../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/runtimeSdk/defineAgenticWorkflow";

type WorkflowLoader = () => Promise<{
  workflow: WorkflowExecution<Record<string, unknown>>;
}>;
export type WorkflowRegistry = Record<string, WorkflowLoader>;
type WorkflowInput<Loader extends WorkflowLoader> = NonNullable<
  Awaited<ReturnType<Loader>>["workflow"]["workflowInputs"]
>;

/* Config projects can load a separate copy of the SDK. */
export const workflowJobRunner = Symbol.for("@prostgles/app/workflowJobRunner");
export type WorkflowJobRunner = { readonly [workflowJobRunner]: true };
const workflowJobMarker: WorkflowJobRunner = { [workflowJobRunner]: true };
export type WorkflowJobUser = Extract<JobDefinition["runAs"], object> | "owner";

/** Bind to the database schema and typeof workflows. */
export const createWorkflowJobDefiner =
  <Schema extends DBSchema, Registry extends WorkflowRegistry>() =>
  <
    Type extends JobDefinition["type"],
    Table extends JobTableName<Schema>,
    const Params extends ParamsSchema = {},
    const Key extends keyof Registry & string = keyof Registry & string,
    Input extends WorkflowInput<Registry[NoInfer<Key>]> = WorkflowInput<
      Registry[NoInfer<Key>]
    >,
  >({
    workflow,
    runAs = "user",
    ...job
  }: Omit<
    JobDefinition<Schema, WorkflowTable<Type, Table>>,
    "params" | "run" | "runAs"
  > &
    (Type extends ScheduleTrigger["type"] ?
      ScheduleTrigger & { runAs: WorkflowJobUser }
    : { runAs?: "user" | WorkflowJobUser }) & {
      type: Type;
      table?: Table & WorkflowTable<Type, Table>;
      params?: Params;
      display?: Partial<JobDisplay>;
      workflow: {
        key: Key;
        autoApproveAllTools?: boolean;
        getInput: (
          ctx: Pick<
            JobContext<Schema, WorkflowTable<Type, Table>, Params>,
            "row" | "params" | "run"
          >,
        ) => Input &
          Record<
            Exclude<keyof Input, keyof WorkflowInput<Registry[NoInfer<Key>]>>,
            never
          >;
      };
    }) => {
    const workflowKey = workflow.key;
    const run = Object.assign(
      async (
        ctx: JobContext<
          Schema,
          WorkflowTable<Type, Table>,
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
            onLog: ctx.log,
            onWarning: ctx.warn,
            onProgress: (percent, message) =>
              ctx.progressWithMessage(percent, 100, message),
          },
        );
      },
      workflowJobMarker,
    );
    return { ...job, workflowKey, runAs, run };
  };

type WorkflowTable<Type, Table> = Type extends "row" ? Table : undefined;
