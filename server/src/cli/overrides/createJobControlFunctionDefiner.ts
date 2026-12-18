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
    withDisplay(
      createServerJobControlFunctionDefiner<S, Context, SUser>()<
        ControlJobs<S, Context, Definitions>
      >(jobs),
    );

/* Controls use the trigger and params before the host resolves runAs. */
type ControlJobs<S, Context, Definitions> = Extract<
  { [Name in keyof Definitions]: OmitDistributive<Definitions[Name], "runAs"> },
  JobsConfig<S, Context>
>;

const withDisplay =
  <Args, Definition>(define: (args: Args) => Definition) =>
  (args: Args & FunctionDisplayOptions<"jobId">) =>
    markFunction({
      ...define(args),
      ...(args.display !== undefined && { display: args.display }),
    });
