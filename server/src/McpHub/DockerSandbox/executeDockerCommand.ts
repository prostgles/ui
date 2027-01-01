import { getDockerRuntime } from "@src/dockerRuntime";
import { resolveBinary } from "@src/ServiceManager/resolveBinary";
import { spawn, type SpawnOptionsWithoutStdio } from "child_process";
import { getSerialisableError } from "prostgles-types";

export type ProcessLog = {
  type: "stdout" | "stderr" | "error";
  text: string;
};

type CommonExecutionResult = {
  command: string;
  exitCode: number;
  timedOut: boolean;
  executionTime: number;
  log: ProcessLog[];
};

export type ExecutionResult =
  | (CommonExecutionResult & {
      state: "close" | "error" | "timed-out" | "aborted";
    })
  | (CommonExecutionResult & {
      state: "error";
      error: ReturnType<typeof getSerialisableError>;
    });

/**
 * Execute a command inside the container
 */
export const executeDockerCommand = async (
  args: string[] = [],
  options: Pick<SpawnOptionsWithoutStdio, "cwd" | "env" | "timeout" | "signal">,
  onLogs?: (logs: ProcessLog[]) => void,
): Promise<ExecutionResult> => {
  const startTime = Date.now();
  const timeout = options.timeout;
  const command = `docker ${args.join(" ")}`;

  return new Promise((resolve) => {
    // Check if already aborted before starting
    if (options.signal?.aborted) {
      resolve({
        state: "error",
        command,
        exitCode: -1,
        timedOut: false,
        executionTime: 0,
        log: [{ type: "error", text: "Execution aborted" }],
      });
      return;
    }
    const { isBroker } = getDockerRuntime();
    const child = spawn(
      isBroker ? "/usr/local/bin/docker" : resolveBinary("docker"),
      args,
      {
        ...options,
        detached: isBroker,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let timedOut = false;
    let ended = false;

    const log: ProcessLog[] = [];

    const appendLog = (item: ProcessLog) => {
      log.push(item);
      if (isBroker && log.length > 128) {
        log.shift();
      }
      onLogs?.(log);
    };

    const timeoutId =
      timeout === undefined ? undefined : (
        setTimeout(() => {
          timedOut = true;
          child.kill("SIGKILL");
          onEnd({
            type: "timed-out",
            error: new Error("Execution timed out"),
            code: -1,
          });
        }, timeout)
      );

    const onEnd = (
      reason:
        | { type: "close"; code: number | null }
        | {
            type: "error" | "timed-out" | "aborted";
            error: Error;
            code: number | null;
          },
    ) => {
      if (ended) return;
      ended = true;
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }

      /* Buildx is a Docker CLI child. Cancel the whole group before accepting another job. */
      if (
        isBroker &&
        child.pid &&
        (reason.type === "aborted" || reason.type === "timed-out")
      ) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ESRCH")
            console.error(error);
        }
      }
      const executionTime = Date.now() - startTime;

      resolve({
        state: reason.type,
        command,
        error:
          reason.type === "error" ?
            getSerialisableError(reason.error)
          : undefined,
        exitCode: reason.code ?? 0,
        timedOut,
        executionTime,
        log,
      });

      if (!child.killed) {
        child.kill();
      }
    };

    child.stdout.on("data", (data: Buffer) => {
      const text = sanitizeForPostgres(data.toString());
      appendLog({ type: "stdout", text });
    });

    child.stderr.on("data", (data: Buffer) => {
      const text = sanitizeForPostgres(data.toString());
      appendLog({ type: "stderr", text });
    });

    child.on("close", (code) => {
      if (timedOut) return;
      if (code !== 0) {
        const stderr = log
          .filter((l) => l.type === "stderr")
          .map((l) => l.text)
          .join("");
        onEnd({ type: "error", error: new Error(stderr), code });
      } else {
        onEnd({ type: "close", code: 0 });
      }
    });

    child.on("error", (error) => {
      if (options.signal?.aborted) {
        onEnd({ type: "aborted", error, code: -1 });
        // If aborted, kill the process
        child.kill("SIGKILL");
      } else {
        log.push({
          type: "error",
          text: error.message,
        });
        onEnd({ type: "error", error, code: -1 });
      }
    });
  });
};

const sanitizeForPostgres = (input: string): string =>
  // eslint-disable-next-line no-control-regex
  input.replace(/\u0000/g, "");
