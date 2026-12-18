import { pickKeys } from "prostgles-types";
import { workflowEnvNames } from "./workflowEnvNames";
import type {
  DeleteParams,
  InsertParams,
  JSONB,
  SelectParams,
  UpdateParams,
} from "prostgles-types";
import type { DefineAgenticWorkflow } from "./defineAgenticWorkflow";

export type ProxyDbCallData =
  | {
      type: "db/execute_sql" | "db/execute_readonly_sql";
      sql: string;
      query_timeout?: number;
      query_params?: unknown[] | Record<string, unknown>;
    }
  | ({
      type: "db/find" | "db/count";
      tableName: string;
      filter?: any;
    } & Omit<SelectParams, "abortSignal" | "returnType">)
  | ({
      type: "db/insert" | "db/insertMany";
      tableName: string;
      data: any;
    } & Omit<InsertParams, "returnType">)
  | ({
      type: "db/update";
      tableName: string;
      filter: any;
      data: any;
    } & Omit<UpdateParams, "returnType">)
  | ({
      type: "db/delete";
      tableName: string;
      filter: any;
    } & Omit<DeleteParams, "returnType">);
export type AgenticWorkflowDefinition = Parameters<DefineAgenticWorkflow>[0];
export type ProxyCallDataDefinitions = {
  type: "definitions";
  definitions: Parameters<DefineAgenticWorkflow>[0];
  usedTables: string[];
};
export const workflowProgressSchema = {
  type: { enum: ["progress"] },
  percent: "number",
  message: "string",
} as const satisfies JSONB.ObjectType["type"];

const workflowMessageSchema = <const Type extends string>(type: Type) =>
  ({
    type: { enum: [type] },
    message: "string",
  }) as const satisfies JSONB.ObjectType["type"];

export const workflowLogSchema = workflowMessageSchema("log");
export const workflowWarningSchema = workflowMessageSchema("warning");

export type ProxyCallData =
  | ProxyCallDataDefinitions
  | {
      type: "agent";
      agentName: string;
      input: string;
    }
  | {
      type: "tool";
      toolName: string;
      serverName: string;
      input: Record<string, unknown> | undefined;
    }
  | JSONB.GetObjectType<typeof workflowProgressSchema>
  | JSONB.GetObjectType<typeof workflowLogSchema>
  | JSONB.GetObjectType<typeof workflowWarningSchema>
  | ProxyDbCallData;

export const WORKFLOW_ENV_VARS = pickKeys(
  process.env,
  Object.values(workflowEnvNames),
  false,
);
