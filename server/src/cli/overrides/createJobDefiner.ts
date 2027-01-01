import type { JobDisplay } from "@common/managedTableSchema";
import type { OmitDistributive } from "@common/utils";
import type {
  JobDefinition,
  JobsOptions,
  ParamsSchema,
} from "prostgles-server";
import type { DBSchema } from "prostgles-types";
import type {
  WorkflowJobRunner,
  WorkflowJobUser,
} from "./createWorkflowJobDefiner";

/** CLI jobs accept a display override and reserve workflow access for workflow jobs. */
export const createJobDefiner =
  <S = void, Context = undefined>(): DefineJobWithDisplay<
    S,
    JobContextWithoutWorkflows<Context>
  > =>
  <Definition>(definition: Definition) =>
    definition;

export type JobTableName<S> = S extends DBSchema ? keyof S & string : string;
type NonRowJobType = JobDefinition<void, undefined>["type"];
type DefineJobWithDisplay<S, Context> = {
  <Table extends JobTableName<S>, const Params extends ParamsSchema = {}>(
    definition: JobDefinition<S, Table, Params, Context> & {
      table: Table;
    } & WithDisplay,
  ): typeof definition;
  <
    const Params extends ParamsSchema = {},
    Type extends NonRowJobType = NonRowJobType,
  >(
    definition: JobDefinition<S, undefined, Params, Context> & {
      type: Type;
    } & WithDisplay,
  ): typeof definition;
};

type WithDisplay = { display?: Partial<JobDisplay> };
type JobContextWithoutWorkflows<Context> =
  "startAgenticWorkflow" extends keyof Context ?
    Omit<Context, "startAgenticWorkflow">
  : Context;
type AppJob<S, Context> = JobsOptions<S, Context>["definitions"][string];

export type AppJobsOptions<S, Context> = Omit<
  JobsOptions<S, Context>,
  "definitions"
> & {
  /** Keep historical owner IDs when enabling user sync. New writes still require a synced user. */
  userForeignKey?: "NOT VALID";
  definitions: Record<
    string,
    WithDisplay &
      (
        | (AppJob<S, JobContextWithoutWorkflows<Context>> & {
            workflowKey?: never;
          })
        | (OmitDistributive<AppJob<S, Context>, "runAs"> & {
            workflowKey: string;
            run: WorkflowJobRunner;
            runAs: "user" | WorkflowJobUser;
          })
      )
  >;
};
