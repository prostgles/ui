import { spawn } from "child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { validateConfigModules } from "../cli/getConfigModuleErrors";
import { logTimedStep } from "../utils/logTimedStep";

export const compileSchemaConfigProject = (configPath: string) =>
  new Promise<void>((resolve, reject) => {
    let tscPath: string;
    try {
      tscPath = require.resolve("typescript/bin/tsc", {
        paths: [configPath],
      });
    } catch {
      reject(
        new Error(
          `TypeScript is not installed in config project ${configPath}. Run npm install in that project.`,
        ),
      );
      return;
    }
    const finishCompilation = logTimedStep("Compiling config TypeScript");
    /* Remove stale migrations while preserving output reused by incremental builds. */
    const migrationsDirectory = join(configPath, "build", "src", "migrations");
    if (existsSync(migrationsDirectory)) {
      for (const filename of readdirSync(migrationsDirectory)) {
        if (
          filename.endsWith(".js") &&
          ![".ts", ".js"].some((extension) =>
            existsSync(
              join(
                configPath,
                "src",
                "migrations",
                filename.slice(0, -3) + extension,
              ),
            ),
          )
        ) {
          rmSync(join(migrationsDirectory, filename));
        }
      }
    }
    const child = spawn(process.execPath, [tscPath, "--project", configPath], {
      cwd: configPath,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) {
        try {
          finishCompilation();
          const finishValidation = logTimedStep("Validating config modules");
          validateConfigModules(configPath);
          finishValidation();
          resolve();
        } catch (error) {
          reject(error);
        }
        return;
      }
      reject(new Error(`tsc exited code=${code} signal=${signal}`));
    });
  });
