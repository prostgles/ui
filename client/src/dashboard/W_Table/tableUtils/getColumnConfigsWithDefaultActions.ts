import type { ActionColumnsParams } from "@common/actionColumn";
import { hasCardFieldLists } from "@common/ColumnConfig/cardLayout";
import type { ActionColumnValue } from "@common/createActionColumn";
import { getFunctionOptions, isJobTableAction } from "@common/functionOptions";
import { resolveRelatedAction } from "@common/resolveActionFunction";
import {
  getRowActions,
  isDefined,
  type ServerFunctionHandler,
} from "prostgles-types";
import type { DBSchemaTableWithOptions } from "../../Dashboard/getTables";
import { getColumnActions } from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { getActionMatcher } from "./excludeFkeyActions";
import { getJoinPathStr } from "./getJoinPaths";
import { getReferenceJoinPath } from "./getReferenceJoinPath";

export const ACTION_BUTTON_WIDTH = 200;

export const getColumnConfigsWithDefaultActions = (
  table: DBSchemaTableWithOptions,
  methods: ServerFunctionHandler,
  tables: DBSchemaTableWithOptions[],
): Pick<DBSchemaTableWithOptions, "columnConfigs" | "card"> => {
  const { card } = table;
  const columnConfigs = { ...table.columnConfigs };
  const generated: string[] = [];
  const addColumn = (base: string, config: (typeof columnConfigs)[string]) => {
    const name = getActionColumnName({ ...table, columnConfigs }, base);
    columnConfigs[name] = { show: true, ...config };
    generated.push(name);
  };

  const configured = Object.entries(columnConfigs).map(([name, config]) => ({
    name,
    ...config,
  }));
  const isPlaced = getActionMatcher(
    configured.flatMap((column) => getColumnActions(column) ?? []),
    table,
    methods,
  );
  const storedActions = table.columns.flatMap((column) => {
    const config = columnConfigs[column.name];
    if (
      !column.select ||
      config?.format ||
      config?.nested ||
      config?.computedConfig ||
      column.defaultRenderAs?.params.component !== "ActionColumns"
    ) {
      return [];
    }
    columnConfigs[column.name] = { show: false, ...config };
    const defaultValue = column.jsonbSchema?.defaultValue as
      ActionColumnValue | undefined;
    return [
      {
        columnName: column.name,
        defaultValue,
        isJob: !!methods[defaultValue?.methodName ?? ""]?.jobControl,
      },
    ];
  });
  const storedColumns = (job: boolean) =>
    storedActions
      .filter((action) => action.isJob === job && !isPlaced?.(action))
      .map(({ columnName }) => ({ columnName }));
  const rowActions = getRowActions(methods, table).filter(
    (action) =>
      !isPlaced?.(action) &&
      (isJobTableAction(action, methods, table.name) ||
        !getFunctionOptions(methods[action.methodName])?.showInTableHeader
          ?.length),
  );
  const jobs: ActionColumnsParams["actions"] = [];
  const jobNames = new Set<string>();
  const ordinary: ActionColumnsParams["actions"] = [];
  for (const { methodName, argName } of rowActions) {
    const job = methods[methodName]?.jobControl;
    if (job?.jobsTableName === table.name) {
      ordinary.push({ methodName, argName });
    } else if (job?.sourceRow?.table === table.name) {
      jobNames.add(job.jobName);
      jobs.push({ methodName, argName });
    } else if (
      !job &&
      !storedActions.some(
        ({ defaultValue }) =>
          defaultValue?.methodName === methodName &&
          (!defaultValue.argName || defaultValue.argName === argName),
      )
    ) {
      ordinary.push({ methodName, argName });
    }
  }
  const actions: ActionColumnsParams["actions"] = [
    ...storedColumns(true),
    ...jobs,
    ...storedColumns(false),
    ...ordinary,
  ];
  if (actions.length) {
    /* Neither sibling operations nor mutually exclusive job-table actions need extra width. */
    const jobControls = actions.filter((action) =>
      isJobTableAction(action, methods, table.name),
    );
    const groupedCount =
      jobs.length - jobNames.size + Math.max(0, jobControls.length - 1);
    addColumn("Actions", {
      label: "Actions",
      ...(groupedCount > 0 && {
        width: (actions.length - groupedCount) * ACTION_BUTTON_WIDTH,
      }),
      format: { type: "ActionColumns", params: { actions } },
    });
  }

  /* One nested column per FK uses the target row's normal action query and renderer. */
  const related = Object.entries(methods).flatMap(([methodName, method]) =>
    (getFunctionOptions(method)?.showOnRelatedRows ?? [])
      .filter((placement) => placement.table === table.name)
      .map((placement) =>
        resolveRelatedAction(tables, methods, methodName, placement),
      )
      .filter(isDefined),
  );
  for (const [pathKey, group] of Map.groupBy(related, ({ reference }) =>
    getJoinPathStr([getReferenceJoinPath(reference)]),
  )) {
    const [first] = group;
    if (!first) {
      continue;
    }
    const { target, column, reference } = first;
    const explicitActions = configured.flatMap(({ nested }) =>
      nested && getJoinPathStr(nested.path) === pathKey ?
        nested.columns.flatMap((child) => getColumnActions(child) ?? [])
      : [],
    );
    const isExplicit = getActionMatcher(explicitActions, target, methods);
    const requested = group
      .map(({ action }) => action)
      .filter((action) => !isExplicit?.(action));
    const isRequested = getActionMatcher(requested, target, methods);
    if (!isRequested) {
      continue;
    }
    /* Include sibling operations of this job, even when other jobs share its ID column. */
    const actions = getRowActions(methods, target)
      .filter(isRequested)
      .map(({ methodName, argName }) => ({ methodName, argName }));
    addColumn(`Actions_${column.name}`, {
      label: `${target.label} actions`,
      width: requested.length * ACTION_BUTTON_WIDTH,
      nested: {
        path: [getReferenceJoinPath(reference)],
        joinType: "left",
        limit: 1,
        display: { type: "values", labels: "none" },
        columns: [
          {
            name: getActionColumnName(target, "RelatedActions"),
            format: { type: "ActionColumns", params: { actions } },
          },
        ],
      },
    });
  }
  return {
    columnConfigs,
    card:
      generated.length && card && hasCardFieldLists(card) ?
        {
          ...card,
          summaryFields: [
            ...new Set([...(card.summaryFields ?? []), ...generated]),
          ],
        }
      : card,
  };
};

const getActionColumnName = (table: DBSchemaTableWithOptions, base: string) => {
  let name = base;
  let suffix = 1;
  while (
    table.columnConfigs?.[name] ||
    table.columns.some((c) => c.name === name)
  ) {
    name = `${base}_${suffix++}`;
  }
  return name;
};
