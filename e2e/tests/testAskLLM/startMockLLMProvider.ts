import { createServer } from "node:http";

export const startMockLLMProvider = async () => {
  const server = createServer((request, response) => {
    request.resume();
    const isModelsRequest =
      request.method === "GET" && request.url === "/v1/models";
    const isChatRequest =
      request.method === "POST" && request.url === "/v1/chat/completions";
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
              { message: { role: "assistant", content: "Mocked response" } },
            ],
          }
        : { error: "Unknown endpoint" },
      ),
    );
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
