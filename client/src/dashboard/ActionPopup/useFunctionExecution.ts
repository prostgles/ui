import { getFunctionOptions } from "@common/functionOptions";
import { isCompleteJSONB } from "@components/JSONBSchema/isCompleteJSONB";
import type { AnyObject, ClientServerFunction } from "prostgles-types";
import {
  getCommonFunctionInputFields,
  getFunctionInputSchema,
  getFunctionInputVariants,
  omitKeys,
} from "prostgles-types";
import { useState } from "react";
import type { Prgl } from "../../App";

export const useFunctionExecution = (
  method: ClientServerFunction,
  fixedArgs: AnyObject,
  tables: Prgl["tables"],
  onExecuted?: (result: unknown) => void,
) => {
  const [args, setArgs] = useState<AnyObject>(() =>
    omitKeys(getDefaultFunctionArgs(method), Object.keys(fixedArgs)),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [execution, setExecution] = useState<Execution>({ status: "idle" });
  const inputSchema = method.inputSchema ?? {};
  const fixedNames = Object.keys(fixedArgs);
  const editableSchema = getFunctionInputSchema(inputSchema, fixedNames);
  const isRunning = execution.status === "running";
  const params = Object.fromEntries(
    Object.entries({ ...args, ...fixedArgs }).filter(
      ([, value]) => value !== undefined,
    ),
  );
  const hasErrors = !isCompleteJSONB(
    params,
    getFunctionInputSchema(inputSchema),
    tables,
  );
  const setResult = (result: unknown) => {
    setExecution({ status: "success", result });
  };

  const run = async () => {
    if (isRunning) return;
    if (hasErrors) {
      setShowErrors(true);
      return;
    }
    setShowErrors(false);
    setExecution({ status: "running" });
    try {
      const result = await method.run(method.inputSchema ? params : undefined);
      setResult(result);
      onExecuted?.(result);
    } catch (error) {
      setExecution({ status: "error", error });
    }
  };

  return {
    args,
    setArgs: (newArgs: AnyObject) => {
      if (isRunning) return;
      setArgs(newArgs);
      setExecution({ status: "idle" });
    },
    editableSchema,
    editableArgNames: [
      ...new Set(getFunctionInputVariants(inputSchema).flatMap(Object.keys)),
    ].filter((name) => !fixedNames.includes(name)),
    showErrors,
    hasErrors,
    isRunning,
    execution,
    setResult,
    run,
  };
};

type Execution =
  | { status: "idle" | "running" }
  | { status: "success"; result: unknown }
  | { status: "error"; error: unknown };

const getDefaultFunctionArgs = (method: ClientServerFunction): AnyObject => {
  const defaults = getFunctionOptions(method)?.defaultArgs ?? {};
  return Object.fromEntries(
    Object.entries(
      getCommonFunctionInputFields(method.inputSchema ?? {}),
    ).flatMap(([name, input]) => {
      const value =
        name in defaults ? defaults[name]
        : typeof input !== "string" && "defaultValue" in input ?
          input.defaultValue
        : undefined;
      return value === undefined ? [] : [[name, value]];
    }),
  );
};
