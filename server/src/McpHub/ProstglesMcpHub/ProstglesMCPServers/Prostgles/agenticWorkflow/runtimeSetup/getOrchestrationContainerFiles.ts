import { getAgenticWorkflowDockerCoreFiles } from "./getAgenticWorkflowDockerCoreFiles";
import { getAgenticWorkflowFiles } from "./getDefineAgenticWorkflowTsWithDbAndMcpTypes";

export const getOrchestrationContainerFiles = async ({
  workflowTs,
  package_dependencies,
  ...options
}: Parameters<typeof getAgenticWorkflowFiles>[0] & {
  userId: string;
  workflowTs: string;
  package_dependencies: Record<string, string> | undefined;
}) => {
  return {
    ...(await getAgenticWorkflowFiles(options)),
    "index.ts": workflowTs,
    ...getAgenticWorkflowDockerCoreFiles(package_dependencies),
  };
};
