import { getActionCaseSelect } from "@common/actionColumn";
import {
  getFunctionActionValueKey,
  getFunctionOptions,
} from "@common/functionOptions";
import { getJobActionValueKey, getJobStatusSelect } from "@common/jobAction";
import {
  defineJoin,
  getJobJoinPaths,
  getRowActions,
  type AnyObject,
  type ClientServerFunction,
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
  for (const { methodName } of getRowActions(methods, table)) {
    const method = methods[methodName];
    Object.assign(
      select,
      getActionStateSelect(method, methodName, table, tables),
    );
    const job = method?.jobControl;
    if (!allowJoins || job?.sourceRow?.table !== table.name) {
      continue;
    }
    const key = getJobActionValueKey(job);
    if (Object.hasOwn(select, key)) {
      continue;
    }

    const { toJob } = getJobJoinPaths(job.jobsTableName, job.sourceRow);
    const jobSelect = getJobStatusSelect(
      tables.find(({ name }) => name === job.jobsTableName),
      ["warnings"],
    );
    if (jobSelect && getJoinOption(tables, table.name, toJob)) {
      select[key] = defineJoin({ $leftJoin: [toJob], select: jobSelect });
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
  const job = method?.jobControl;
  const target =
    job?.jobsTableName === table.name && job.sourceRow ?
      getJobJoinPaths(job.jobsTableName, job.sourceRow).toSourceRow
    : undefined;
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
