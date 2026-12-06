import path from "node:path";
import { configModuleConventions } from "./configModuleConventions";

export const getConfigModules = (
  fileNames: readonly string[],
  projectPath: string,
) => {
  const errors = new Map<string, string[]>();
  const migrationVersions = new Map<number, string>();
  const modules = fileNames.flatMap((fileName) => {
    const [sourceFolder, folder, ...relativePath] = path
      .relative(projectPath, fileName)
      .split(path.sep);
    if (sourceFolder !== "src" || !fileName.endsWith(".ts")) return [];
    const fileType = path.basename(fileName).split(".").at(-2);
    const convention = configModuleConventions.find(
      ({ folder: conventionFolder, type, aggregateName, legacySuffix }) =>
        conventionFolder === folder &&
        (type === "migration" ||
          fileType === type ||
          fileType === aggregateName ||
          fileType === legacySuffix),
    );
    if (!convention) return [];
    const { type, aggregateName } = convention;
    if (type === "migration") {
      if (fileName.endsWith(".d.ts")) return [];
      const filename = path.basename(fileName);
      const [prefix = ""] = filename.split("_");
      const version = Number(prefix);
      if (
        relativePath.length !== 1 ||
        !/^\d+$/.test(prefix) ||
        !Number.isSafeInteger(version) ||
        version < 1 ||
        !filename.endsWith(".migration.ts") ||
        filename.slice(prefix.length + 1, -".migration.ts".length).length === 0
      ) {
        errors.set(fileName, [
          "Use src/migrations/<positive integer>_<description>.migration.ts, without subfolders.",
        ]);
      } else {
        const duplicate = migrationVersions.get(version);
        if (duplicate) {
          const message = `Duplicate migration version: ${version}`;
          errors.set(fileName, [message]);
          errors.set(duplicate, [message]);
        }
        migrationVersions.set(version, fileName);
      }
    }
    const isAggregate =
      aggregateName && path.basename(fileName) === `${aggregateName}.ts`;
    const stem = path.basename(fileName).slice(0, -`.${fileType}.ts`.length);
    const [firstWord = "", ...remainingWords] = stem.split(/[-_.]/);
    const name =
      firstWord.slice(0, 1).toLowerCase() +
      firstWord.slice(1) +
      remainingWords.map(capitalize).join("");
    const suffix = capitalize(type);
    const exportName =
      type === "migration" ? "default"
      : isAggregate ? aggregateName
      : name.endsWith(suffix) ? name
      : name + suffix;
    if (type !== "migration" && fileType !== type && !isAggregate) {
      errors.set(fileName, [
        `Use the .${type}.ts suffix instead of .${fileType}.ts.`,
      ]);
    }
    return [
      {
        fileName,
        exportName,
        type,
        entryName: aggregateName && !isAggregate ? stem : undefined,
        aggregateName,
      },
    ];
  });
  return { modules, errors };
};

export type ConfigModule = ReturnType<
  typeof getConfigModules
>["modules"][number];

const capitalize = (value: string) =>
  value.slice(0, 1).toUpperCase() + value.slice(1);
