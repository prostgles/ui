import type { ActionExecutionOption } from "@common/actionColumn";
import type {
  FunctionOptions,
  FunctionOutput,
  FunctionResult,
} from "@common/functionOptions";
import type {
  RestrictedFunctionContext,
  ServerFunctionContextMarker,
  ServerFunctionDefinition,
  ServerFunctionGroup,
  SessionUser,
  UnrestrictedFunctionContext,
} from "prostgles-server";
import type {
  DBSchema,
  JSONBObjectTypeIfDefined,
  MaybePromise,
} from "prostgles-types";

const definedFunction = Symbol("defineFunction");
export type FunctionMarker = { readonly [definedFunction]: true };
export const markFunction = <T>(definition: T): T & FunctionMarker => ({
  ...definition,
  [definedFunction]: true,
});

export const defineFunction: DefineFunction<true> & DefineFunction<false> =
  markFunction;

export type FunctionDisplayOptions<
  Output extends FunctionOutput = FunctionOutput,
  S = void,
  Target = never,
  ExcludedOption extends ActionExecutionOption = never,
> = {
  display?: FunctionOptions<Output | undefined, ExcludedOption> &
    (S extends DBSchema ? { showOnRelatedRows?: RelatedRow<S, Target>[] }
    : unknown);
};

type RelatedRow<S extends DBSchema, Target> =
  Target extends keyof S ? ReferenceOptions<S[Target]["referencedBy"]> : never;

type ReferenceOptions<References> = {
  [Table in keyof References]: References[Table] extends (
    readonly [infer Column]
  ) ?
    { table: Table; via?: Column }
  : References[Table] extends readonly (infer Column)[] ?
    { table: Table; via: Column }
  : never;
}[keyof References];

type LookupTable<Input> =
  Input extends readonly (infer Variant)[] ? LookupTable<Variant>
  : Extract<
      Input[keyof Input],
      { type: "RowLookup" | "ValueLookup"; table: string }
    >["table"];

export type FunctionDefinitionWithDisplay = ServerFunctionDefinition &
  FunctionDisplayOptions;

/* A spread can keep the marker while replacing run or display. Check the final pair. */
type WithOutput<Output extends FunctionOutput> =
  FunctionDisplayOptions<Output> & {
    run: (...args: never[]) => MaybePromise<FunctionResult<Output>>;
  };
type OutputKey = NonNullable<FunctionOutput>;
export type DefinedFunction = FunctionMarker &
  (
    | WithOutput<undefined>
    | { [Key in OutputKey]: WithOutput<Key> }[OutputKey]
    | WithOutput<OutputKey>
  );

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
        DefinedFunction
    >;
  }
>;

type DefineFunction<Unrestricted extends boolean> = <
  const Input extends ServerFunctionDefinition["inputSchema"] = undefined,
  S = void,
  SUser extends SessionUser = SessionUser,
  Context = undefined,
  Output extends FunctionOutput = undefined,
  Return extends FunctionResult<Output> = FunctionResult<Output>,
>(
  definition: FunctionDisplayOptions<
    Output,
    S,
    LookupTable<Input>,
    "mustConfirm"
  > & {
    inputSchema?: Input;
    description?: string;
    run: (
      args: JSONBObjectTypeIfDefined<Input>,
      context: Unrestricted extends true ?
        UnrestrictedFunctionContext<S, SUser, Context>
      : RestrictedFunctionContext<S, SUser, Context>,
    ) => MaybePromise<Return>;
  } & (Unrestricted extends true ? { unrestrictedDbAccess: true }
    : { unrestrictedDbAccess?: undefined }),
) => NoInfer<typeof definition> &
  FunctionMarker &
  ServerFunctionContextMarker<S, SUser, Context>;
