import type {
  FunctionOptions,
  FunctionOptionsMap,
  PublishedFunctionOptions,
} from "@common/functionOptions";
import type { JobDisplay } from "@common/managedTableSchema";
import type { ClientServerFunctionSchema } from "prostgles-types";
import type { FunctionDisplayOptions } from "../cli/overrides/defineFunction";
import type { SchemaConfig } from "../schemaConfig";

export const modifyClientFunctionSchema =
  (
    configuredOptions: FunctionOptionsMap | null | undefined,
    publishedOptions: FunctionOptionsMap,
    jobDisplays?: Record<string, JobDisplay>,
    jobs?: SchemaConfig["jobs"],
  ) =>
  ({
    display: functionDisplay,
    ...method
  }: ClientServerFunctionSchema<
    FunctionDisplayOptions & { function_options?: FunctionOptions }
  >): ClientServerFunctionSchema => {
    const inherited = functionDisplay ?? method.function_options;
    const published = publishedOptions[method.name];
    const configured = configuredOptions?.[method.name];
    const options = { ...inherited, ...published, ...configured };
    const jobName = method.jobControl?.jobName;
    const display = jobName && jobDisplays?.[jobName];
    if (!display) return { ...method, function_options: options };

    return {
      ...method,
      function_options: {
        title: display.title,
        ...options,
        workflowKey: jobs?.definitions[jobName]?.workflowKey,
        action: {
          ...inherited?.action,
          ...published?.action,
          ...configured?.action,
          defaultValue: {
            text: display.title,
            icon: display.icon,
            color: display.color,
            ...inherited?.action?.defaultValue,
            ...published?.action?.defaultValue,
            ...configured?.action?.defaultValue,
          },
        },
      } satisfies PublishedFunctionOptions,
    };
  };
