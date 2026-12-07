import type { JobDisplay } from "@common/managedTableSchema";
import {
  createJobDefiner as createServerJobDefiner,
  type JobContext,
  type JobDefinition,
  type JobsOptions,
  type ManualTrigger,
  type ParamsSchema,
  type RowTrigger,
  type ScheduleTrigger,
} from "prostgles-server";
import type { DBSchema } from "prostgles-types";

/** CLI jobs use the server definer with an optional UI display override. */
export const createJobDefiner = createServerJobDefiner as <
  S = void,
  Context = undefined,
>() => {
  <
    Table extends (S extends DBSchema ? keyof S & string : string),
    const Params extends ParamsSchema = {},
  >(
    definition: Omit<
      JobDefinition,
      "trigger" | "retention" | "run" | "params"
    > & {
      trigger: RowTrigger<S, Table>;
      run: (
        ctx: JobContext<S, Table, Params, Context>,
      ) => ReturnType<JobDefinition["run"]>;
      retention?: never;
      params?: Params;
    } & WithDisplay,
  ): JobDefinition<S, Table, Params, Context> & WithDisplay;
  <
    const Params extends ParamsSchema = {},
    Trigger extends ScheduleTrigger | ManualTrigger =
      ScheduleTrigger | ManualTrigger,
  >(
    definition: JobDefinition<S, undefined, Params, Context> & {
      trigger: Trigger;
    } & WithDisplay,
  ): JobDefinition<S, undefined, Params, Context> & {
    trigger: Trigger;
  } & WithDisplay;
};

type WithDisplay = { display?: Partial<JobDisplay> };
export type AppJobsOptions<S, Context> = Omit<
  JobsOptions<S, Context>,
  "definitions"
> & {
  /** Keep historical owner IDs when enabling user sync. New writes still require a synced user. */
  userForeignKey?: "NOT VALID";
  definitions: Record<
    string,
    JobsOptions<S, Context>["definitions"][string] &
      WithDisplay & { workflowKey?: string }
  >;
};
