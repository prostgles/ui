import { getActionStateSelect } from "@common/functionOptions";
import { getJobActionValueKey, getJobStatusSelect } from "@common/jobAction";
import {
  defineJoin,
  getActionFunctions,
  type AnyObject,
  type JobRecord,
  type ParsedJoinPath,
  type ServerFunctionHandler,
} from "prostgles-types";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { getJoinOption } from "../W_Table/tableUtils/getJoinPaths";

export const getTableActionSelect = (
  methods: ServerFunctionHandler,
  table: DBSchemaTableWJoins,
  tables: DBSchemaTableWJoins[],
  allowJoins = true,
) => {
  const select: AnyObject = {};
  for (const { methodName } of getActionFunctions(methods, table)) {
    const method = methods[methodName];
    Object.assign(select, getActionStateSelect(method, methodName));
    const job = method?.jobControl;
    if (!allowJoins || !job?.triggerRowArgName) {
      continue;
    }
    const key = getJobActionValueKey(job);
    if (Object.hasOwn(select, key)) {
      continue;
    }

    const jobsPath = {
      table: job.jobsTableName,
      on: [{ [job.rowJobIdColumn]: "id" satisfies keyof JobRecord }],
    } satisfies ParsedJoinPath;

    const jobSelect = getJobStatusSelect(
      tables.find(({ name }) => name === job.jobsTableName),
      ["progress_message", "warnings"],
    );
    if (jobSelect && getJoinOption(tables, table.name, jobsPath)) {
      select[key] = defineJoin({ $leftJoin: [jobsPath], select: jobSelect });
    }
  }
  return select;
};
