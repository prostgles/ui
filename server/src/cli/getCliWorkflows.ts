import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { isObject } from "prostgles-types";
import ts from "typescript";
import type { WorkflowConfig } from "../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getConfiguredWorkflow";
import type { WorkflowRegistry } from "./overrides/createWorkflowJobDefiner";
import { unwrapExpression } from "./getConfigAggregateErrors";

const workflowDirectory = "src/workflows";
const workflowRegistryModule = `${workflowDirectory}/workflows`;
export const workflowRegistryPath = `${workflowRegistryModule}.ts`;

/** Resolve the registered imports without loading a workflow or its dependencies on the host. */
export const getCliWorkflows = (
  projectPath: string,
  configured: WorkflowRegistry,
) => {
  const registry = require(
    join(projectPath, "build", workflowRegistryModule + ".js"),
  ) as { workflows: WorkflowRegistry };
  if (configured !== registry.workflows) {
    throw new Error(
      `Pass the workflows map from ${workflowRegistryPath} to the config.`,
    );
  }
  const registryFile = join(projectPath, workflowRegistryPath);
  const imports = getWorkflowImports(
    ts.createSourceFile(
      registryFile,
      readFileSync(registryFile, "utf8"),
      ts.ScriptTarget.Latest,
    ),
  );
  const workflows = Object.create(null) as Record<string, WorkflowConfig>;
  for (const [key, source] of imports) {
    const folder = dirname(source);
    const manifest = join(
      projectPath,
      workflowDirectory,
      folder,
      "package.json",
    );
    const packageDependencies =
      folder !== "." && existsSync(manifest) ?
        readWorkflowDependencies(projectPath, manifest)
      : undefined;
    workflows[key] = {
      source: join(workflowDirectory, source),
      packageDependencies,
    };
  }
  return workflows;
};

export const getWorkflowImports = (file: ts.SourceFile) => {
  const declaration = file.statements
    .filter(ts.isVariableStatement)
    .filter((statement) =>
      statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      ),
    )
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === "workflows");
  const registry =
    declaration?.initializer && unwrapExpression(declaration.initializer);
  if (!registry || !ts.isObjectLiteralExpression(registry)) {
    throw new Error(
      `Export a named workflows object from ${workflowRegistryPath}.`,
    );
  }
  const imports = new Map<string, string>();
  for (const property of registry.properties) {
    const key =
      property.name &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text;
    const loader = ts.isPropertyAssignment(property) && property.initializer;
    const call =
      loader &&
      ts.isArrowFunction(loader) &&
      !ts.isBlock(loader.body) &&
      unwrapExpression(loader.body);
    const argument =
      call &&
      ts.isCallExpression(call) &&
      call.expression.kind === ts.SyntaxKind.ImportKeyword &&
      call.arguments[0];
    const specifier = argument && ts.isStringLiteral(argument) && argument.text;
    if (
      !key ||
      key.includes("/") ||
      key.includes("\\") ||
      (specifier !== `./${key}.workflow.js` &&
        specifier !== `./${key}/${key}.workflow.js`)
    ) {
      throw new Error(
        `In ${workflowRegistryPath}, map each key to () => import("./<key>.workflow.js") or () => import("./<key>/<key>.workflow.js").`,
      );
    }
    imports.set(key, specifier.slice(0, -3) + ".ts");
  }
  return imports;
};

const readWorkflowDependencies = (
  projectPath: string,
  manifest: string,
): WorkflowConfig["packageDependencies"] => {
  const resolved = realpathSync(manifest);
  const relativePath = relative(realpathSync(projectPath), resolved);
  if (
    relativePath === ".." ||
    relativePath.startsWith(".." + sep) ||
    isAbsolute(relativePath)
  ) {
    throw new Error("Workflow package.json must be inside the config project");
  }
  const pkg: unknown = JSON.parse(readFileSync(resolved, "utf8"));
  if (!isObject(pkg)) {
    throw new Error(`Invalid workflow package.json: ${manifest}`);
  }
  const dependencies: unknown = pkg.dependencies;
  if (dependencies === undefined) return;
  if (
    !isObject(dependencies) ||
    Object.values(dependencies).some((version) => typeof version !== "string")
  ) {
    throw new Error(
      `Expected npm dependency names and versions in ${manifest}`,
    );
  }
  return dependencies;
};
