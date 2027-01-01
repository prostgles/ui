import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { mcpToolGrantSchema } from "@common/mcp/mcpToolAccess";
import { tableConfigAccessControl } from "@src/tableConfig/tableConfigAccessControl";
import { defineFunction } from "prostgles-server";
import { isEmpty, type JSONB } from "prostgles-types";
import { defineFunctionGroup } from "./defineFunctionGroup";

const changes = <const T extends JSONB.ObjectType["type"]>(arrayOfType: T) =>
  ({
    type: { add: { arrayOfType }, remove: { arrayOfType } },
    optional: true,
  }) as const;

const { dbPermissions, dbsPermissions, llm_budget } =
  tableConfigAccessControl.access_control.columns;

const inputSchema = {
  accessControlId: "integer",
  rule: {
    optional: true,
    type: {
      name: { type: "string", nullable: true, optional: true },
      dbPermissions: { ...dbPermissions.jsonbSchema, optional: true },
      dbsPermissions: {
        type: dbsPermissions.jsonbSchemaType,
        nullable: dbsPermissions.nullable,
        optional: true,
      },
      llm_budget: {
        type: llm_budget.jsonbSchemaType,
        nullable: llm_budget.nullable,
        optional: true,
      },
    },
  },
  userTypes: changes({
    user_type: { type: "ValueLookup", table: "user_types", column: "id" },
  }),
  methods: changes({ published_method_id: "integer" }),
  credentials: changes({ credential_id: "integer" }),
  prompts: changes({ prompt_id: "integer" }),
  mcpTools: changes(mcpToolGrantSchema),
} as const;

export const accessRuleFunctions = defineFunctionGroup({
  userFilter: {
    type: { $in: [USER_TYPES.ADMIN, USER_TYPES.CONNECTION_ADMIN] },
  },
  functions: {
    updateAccessRule: defineFunction({
      inputSchema,
      run: (
        {
          accessControlId,
          rule,
          userTypes,
          methods,
          credentials,
          prompts,
          mcpTools,
        }: JSONB.GetObjectType<typeof inputSchema, DBGeneratedSchema>,
        { withClientDbTx },
      ) =>
        withClientDbTx(async (dbx) => {
          /* Check rule access even when only its grants are changing. */
          const filter = { id: accessControlId };
          const saved =
            rule && !isEmpty(rule) ?
              await dbx.access_control.update(filter, rule, {
                returning: { id: 1 },
                multi: false,
              })
            : await dbx.access_control.findOne(filter, { select: { id: 1 } });
          if (!saved) {
            throw new Error("Access rule not found");
          }

          /* Apply the grant changes in the same transaction as the rule. */
          const applyChanges = async <Grant extends object>(
            changes: { add: Grant[]; remove: Grant[] } | undefined,
            table: GrantTable<NoInfer<Grant> & { access_control_id: number }>,
          ) => {
            if (!changes) {
              return;
            }
            const row = (grant: Grant) => ({
              ...grant,
              access_control_id: accessControlId,
            });
            if (changes.remove.length) {
              await table.delete({ $or: changes.remove.map(row) });
            }
            if (changes.add.length) {
              await table.insertMany(changes.add.map(row), {
                onConflict: "DoNothing",
              });
            }
          };
          await applyChanges(userTypes, dbx.access_control_user_types);
          await applyChanges(methods, dbx.access_control_methods);
          await applyChanges(credentials, dbx.access_control_llm_credentials);
          await applyChanges(prompts, dbx.access_control_llm_prompts);
          await applyChanges(mcpTools, dbx.access_control_mcp_tools);
        }),
    }),
  },
});

type GrantTable<Row> = {
  delete: (filter: { $or: Row[] }) => Promise<unknown>;
  insertMany: (
    rows: Row[],
    options: { onConflict: "DoNothing" },
  ) => Promise<unknown>;
};
