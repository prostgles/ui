import { once } from "node:events";
import {
  createServer,
  request as requestHttp,
  type IncomingHttpHeaders,
} from "node:http";
import { createConnection, type Socket } from "node:net";
import {
  createWebAccessPolicy,
  effectivePort,
  getWebHostname,
  parseWebUrl,
} from "./checkConfigAccess";
import { MAX_WEB_RESPONSE_BYTES } from "./readWebResponse";

export const startWebProxy = async (
  config: Parameters<typeof createWebAccessPolicy>[0],
) => {
  const checkAccess = createWebAccessPolicy(config);
  const sockets = new Set<Socket>();
  let remainingBytes = MAX_WEB_RESPONSE_BYTES;
  const countResponseBytes = (chunk: Buffer) => {
    remainingBytes -= chunk.byteLength;
    if (remainingBytes < 0) sockets.forEach((socket) => socket.destroy());
  };
  const getConnectionOptions = async (target: URL) => {
    if (remainingBytes < 0) throw new Error("Proxy response limit exceeded");
    return {
      host: getWebHostname(target),
      port: Number(effectivePort(target)),
      lookup: await checkAccess(target),
    };
  };
  const server = createServer((request, response) => {
    request.once("error", () => response.destroy());
    void (async () => {
      const target = parseWebUrl(request.url ?? "");
      if (target.protocol !== "http:")
        throw new Error("HTTPS requires CONNECT");
      const connectionOptions = await getConnectionOptions(target);
      if (response.destroyed) return;

      const upstream = requestHttp({
        ...connectionOptions,
        agent: false,
        method: request.method,
        path: target.pathname + target.search,
        headers: { ...getForwardHeaders(request.headers), host: target.host },
      });
      response.once("close", () => upstream.destroy());
      upstream.once("error", () => response.destroy());
      upstream.once("response", (upstreamResponse) => {
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          getForwardHeaders(upstreamResponse.headers),
        );
        upstreamResponse.once("error", () => response.destroy());
        upstreamResponse.on("data", countResponseBytes);
        upstreamResponse.pipe(response);
      });
      request.pipe(upstream);
    })().catch(() => response.destroy());
  });
  server.on("connect", (request, socket, head) => {
    void (async () => {
      const authority = request.url ?? "";
      if (
        !/:\d+$/.test(authority) ||
        ["/", "?", "#", "\\"].some((character) => authority.includes(character))
      ) {
        throw new Error("CONNECT requires a host and port");
      }
      const target = parseWebUrl(`https://${authority}`);
      const connectionOptions = await getConnectionOptions(target);
      if (socket.destroyed) return;

      const upstream = createConnection(connectionOptions);
      socket.once("close", () => upstream.destroy());
      upstream.once("error", () => socket.destroy());
      upstream.once("close", () => socket.destroy());
      upstream.once("connect", () => {
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.on("data", countResponseBytes);
        socket.pipe(upstream).pipe(socket);
      });
    })().catch(() => {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    });
  });

  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => sockets.delete(socket));
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Web MCP proxy did not bind to a TCP port");
  }
  return {
    url: `http://${address.address}:${address.port}`,
    get responseLimitExceeded() {
      return remainingBytes < 0;
    },
    [Symbol.asyncDispose]: async () => {
      const closed = new Promise<void>((resolve) =>
        server.close(() => resolve()),
      );
      sockets.forEach((socket) => socket.destroy());
      await closed;
    },
  };
};

const HOP_BY_HOP_HEADERS = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

const getForwardHeaders = (headers: IncomingHttpHeaders) => {
  const connectionHeaders = headers.connection?.toLowerCase().split(",") ?? [];
  const forwarded = { ...headers };
  for (const name of [...HOP_BY_HOP_HEADERS, ...connectionHeaders]) {
    delete forwarded[name.trim()];
  }
  return forwarded;
};
