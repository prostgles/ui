import {
  functionOutputFields,
  type FunctionOutput,
} from "@common/functionOptions";
import { getJSONBObjectSchemaValidationError, pickKeys } from "prostgles-types";
import type { Prgl } from "../../App";

export const getFunctionOutput = (
  output: FunctionOutput,
  execution: { result: unknown } | undefined,
  tables: Prgl["tables"],
) => {
  if (!output || !execution) {
    return {};
  }
  const { data, error } = getJSONBObjectSchemaValidationError(
    pickKeys(functionOutputFields, [output]),
    execution.result,
    "function result",
    false,
    { allowExtraProperties: true },
  );
  if (!data) {
    return { outputError: `Invalid function result for ${output}. ${error}` };
  }
  if (output === "markdownContent") {
    return { markdownContent: data[output] };
  }
  const jobId = data[output];
  if (jobId === null) {
    return {};
  }
  if (!jobId.trim()) {
    return { outputError: "The function returned an empty job ID." };
  }
  const jobsTable = tables.find(
    ({ managedTableType }) => managedTableType === "jobs",
  );
  if (!jobsTable) {
    return {
      outputError:
        "Job details unavailable. The jobs table is missing or not accessible.",
    };
  }
  return { job: { jobId, tableName: jobsTable.name } };
};
