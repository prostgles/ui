import type { OmitDistributive } from "@common/utils";
import {
  createJobControlFunctionDefiner as createServerJobControlFunctionDefiner,
  type JobsConfig,
  type SessionUser,
} from "prostgles-server";
import type { AppJobsOptions } from "./createJobDefiner";
import { markFunction, type FunctionDisplayOptions } from "./defineFunction";

export const createJobControlFunctionDefiner =
  <S = void, Context = undefined, SUser extends SessionUser = SessionUser>() =>
  <Definitions extends AppJobsOptions<S, Context>["definitions"]>(
    jobs: Definitions & ControlJobs<S, Context, Definitions>,
  ) =>
    withDisplay<S, Definitions>()(
      createServerJobControlFunctionDefiner<S, Context, SUser>()<
        ControlJobs<S, Context, Definitions>
      >(jobs),
    );

/* Check each job before the host resolves runAs, keeping the job keys intact in the emitted declaration. */
type ControlJobs<S, Context, Definitions> = {
  [Name in keyof Definitions]: OmitDistributive<
    Definitions[Name],
    "runAs"
  > extends infer Job extends JobsConfig<S, Context>[string] ?
    Job
  : never;
};

const withDisplay =
  <S, Definitions>() =>
  <Args, Definition>(define: (args: Args) => Definition) =>
  (
    args: Args &
      FunctionDisplayOptions<
        "jobId",
        S,
        JobTable<Definitions, Args>,
        "runImmediately"
      >,
  ) =>
    markFunction({
      ...define(args),
      ...(args.display !== undefined && { display: args.display }),
    });

type JobTable<Definitions, Args> =
  Args extends { jobName: infer Name extends keyof Definitions } ?
    Definitions[Name] extends { table: infer Table } ?
      Table
    : never
  : never;
