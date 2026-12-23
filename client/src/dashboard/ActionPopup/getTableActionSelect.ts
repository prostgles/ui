import { getActionCaseSelect } from "@common/actionColumn";
import {
  getFunctionActionValueKey,
  getFunctionOptions,
} from "@common/functionOptions";
import { getJobActionValueKey, getJobStatusSelect } from "@common/jobAction";
import { jobIdColumn } from "@common/managedTableSchema";
import {
  defineJoin,
  getActionFunctions,
  type AnyObject,
  type ClientServerFunction,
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
    Object.assign(
      select,
      getActionStateSelect(method, methodName, table, tables),
    );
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
      on: [{ [job.rowJobIdColumn]: jobIdColumn }],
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

export const getActionStateSelect = (
  method: ClientServerFunction | undefined,
  key: string,
  table: DBSchemaTableWJoins,
  tables: DBSchemaTableWJoins[],
): AnyObject => {
  const options = getFunctionOptions(method);
  const action = options?.action;
  if (!action?.conditions?.length) {
    return {};
  }
  const target = options?.jobTableAction?.target;
  if (target) {
    const targetTable = tables.find(({ name }) => name === target.table);
    if (!targetTable || !getJoinOption(tables, table.name, target)) {
      return {};
    }
    const canFilter = (condition: Record<string, unknown>): boolean => {
      const group = condition.$and ?? condition.$or;
      if (Array.isArray(group)) {
        return group.every(canFilter);
      }
      return (
        !condition.fieldName ||
        targetTable.columns.some(
          (column) => column.name === condition.fieldName && column.filter,
        )
      );
    };
    if (!action.conditions.every(({ filter }) => canFilter(filter))) {
      return {};
    }
  }
  const expression = getActionCaseSelect({
    ...action,
    joinPath: target && [target],
    defaultValue: action.job ? {} : action.defaultValue,
  });
  return expression ? { [getFunctionActionValueKey(key)]: expression } : {};
};
