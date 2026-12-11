import type { FunctionOptions } from "@common/functionOptions";
import {
  defineFunction as defineServerFunction,
  type RestrictedFunctionContext,
  type ServerFunctionContextMarker,
  type ServerFunctionDefinition,
  type ServerFunctionGroup,
  type SessionUser,
  type UnrestrictedFunctionContext,
} from "prostgles-server";
import type { JSONBObjectTypeIfDefined, MaybePromise } from "prostgles-types";

export const defineFunction: DefineFunction<true> & DefineFunction<false> =
  defineServerFunction;

export type FunctionDisplayOptions = { display?: FunctionOptions };
export type FunctionDefinitionWithDisplay = ServerFunctionDefinition &
  FunctionDisplayOptions;

export type ServerFunctionDefinitions<
  S = void,
  SUser extends SessionUser = SessionUser,
  Context = undefined,
> = Record<
  string,
  Omit<ServerFunctionGroup<S, SUser, Context>, "functions"> & {
    functions: Record<
      string,
      ServerFunctionGroup<S, SUser, Context>["functions"][string] &
        FunctionDisplayOptions
    >;
  }
>;

type DefineFunction<Unrestricted extends boolean> = <
  const Input extends ServerFunctionDefinition["input"] = undefined,
  S = void,
  SUser extends SessionUser = SessionUser,
  Return = unknown,
  Context = undefined,
>(
  definition: FunctionDisplayOptions & {
    input?: Input;
    description?: string;
    run: (
      args: JSONBObjectTypeIfDefined<Input>,
      context: Unrestricted extends true ?
        UnrestrictedFunctionContext<S, SUser, Context>
      : RestrictedFunctionContext<S, SUser, Context>,
    ) => MaybePromise<Return>;
  } & (Unrestricted extends true ? { unrestrictedDbAccess: true }
    : { unrestrictedDbAccess?: undefined }),
) => typeof definition & ServerFunctionContextMarker<S, SUser, Context>;
