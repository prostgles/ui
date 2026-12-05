import { createServer } from "node:http";
import type { ToolUse } from "./utils";

export const startMockLLMProvider = async (
  chatResponses: (ToolUse | Error)[] = [],
) => {
  const server = createServer((request, response) => {
    request.resume();
    const isModelsRequest =
      request.method === "GET" && request.url === "/v1/models";
    const isChatRequest =
      request.method === "POST" && request.url === "/v1/chat/completions";
    const chatResponse = isChatRequest ? chatResponses.shift() : undefined;
    if (chatResponse instanceof Error) {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: chatResponse.message }));
      return;
    }
    const sendResponse = () => {
      response.writeHead(isModelsRequest || isChatRequest ? 200 : 404, {
        "Content-Type": "application/json",
      });
      response.end(
        JSON.stringify(
          isModelsRequest ? { data: [{ id: "mymodel" }] }
          : isChatRequest ?
            {
              usage: { cost: 0.25 },
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: chatResponse?.content ?? "Mocked response",
                    tool_calls: chatResponse?.tool,
                  },
                },
              ],
            }
          : { error: "Unknown endpoint" },
        ),
      );
    };
    if (chatResponse?.duration) {
      const timer = setTimeout(sendResponse, chatResponse.duration);
      response.once("close", () => clearTimeout(timer));
    } else {
      sendResponse();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing mock LLM provider port");
  return {
    apiUrl: `http://127.0.0.1:${address.port}/v1/chat/completions`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
};
