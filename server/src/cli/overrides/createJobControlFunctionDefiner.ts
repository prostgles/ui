import {
  createJobControlFunctionDefiner as createServerJobControlFunctionDefiner,
  type JobsConfig,
  type SessionUser,
} from "prostgles-server";
import { markFunction, type FunctionDisplayOptions } from "./defineFunction";

export const createJobControlFunctionDefiner =
  <S = void, Context = undefined, SUser extends SessionUser = SessionUser>() =>
  <Definitions extends JobsConfig<S, Context>>(jobs: Definitions) =>
    withDisplay(
      createServerJobControlFunctionDefiner<S, Context, SUser>()(jobs),
    );

const withDisplay =
  <Args, Definition>(define: (args: Args) => Definition) =>
  (args: Args & FunctionDisplayOptions<"jobId">) =>
    markFunction({
      ...define(args),
      ...(args.display !== undefined && { display: args.display }),
    });
