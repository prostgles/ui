import { PROSTGLES_MCP_SERVERS_AND_TOOLS } from "@common/prostglesMcp";
import { getOrCreateDockerMCPServerProxy } from "../../../DockerSandbox/dockerMCPServerProxy/dockerMCPServerProxy";
import type { ProstglesMcpServerHandlerTypedFetchTools } from "../../ProstglesMCPServerTypes";
import { getAgenticWorkflowToolSchema } from "./schemas/getAgenticToolSchemas";
import { getContainerToolSchemas } from "./schemas/getContainerToolSchemas";
import { prostglesUiToolSchemas } from "./schemas/prostglesUiToolSchemas";
import { suggestDashboardsToolSchema } from "./schemas/suggestDashboardsToolSchema";

const dockerTools = [
  "run_code_in_sandbox",
  "run_typescript_in_nodejs",
  "create_agentic_workflow",
] as const satisfies (keyof (typeof PROSTGLES_MCP_SERVERS_AND_TOOLS)["prostgles-ui"])[];

export const fetchTools: ProstglesMcpServerHandlerTypedFetchTools<
  (typeof PROSTGLES_MCP_SERVERS_AND_TOOLS)["prostgles-ui"]
> = async (dbs, { mcpTools, toolsAllowed }) => {
  /* Skip Docker setup unless an allowed tool needs the sandbox. */
  const { createContainerToolSchema, suggestAgenticWorkflowSchema } =
    await (async () => {
      if (
        !toolsAllowed.some(
          ({ server_name, name }) =>
            server_name === "prostgles-ui" &&
            dockerTools.some((tool) => tool === name),
        )
      ) {
        return {};
      }
      /** Used to show error early if docker is not setup */
      await getOrCreateDockerMCPServerProxy();

      const suggestAgenticWorkflowSchema = await getAgenticWorkflowToolSchema({
        availableMCPTools: mcpTools,
        dbs,
      });

      const createContainerToolSchema = getContainerToolSchemas(mcpTools);
      return {
        suggestAgenticWorkflowSchema,
        createContainerToolSchema,
      };
    })();

  return {
    ...prostglesUiToolSchemas,
    ...createContainerToolSchema,
    create_agentic_workflow: suggestAgenticWorkflowSchema,
    create_dashboards: suggestDashboardsToolSchema,
  };
};
