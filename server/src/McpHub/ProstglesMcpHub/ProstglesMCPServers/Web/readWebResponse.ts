import { TransformStream } from "node:stream/web";
import { Response } from "undici";

export const MAX_WEB_RESPONSE_MIB = 50;
export const MAX_WEB_RESPONSE_BYTES = MAX_WEB_RESPONSE_MIB * 1024 * 1024;

export const readSnapshotDownload = async (response: Response) => {
  const mediaType =
    response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() ?? "";
  if (isTextContentType(mediaType)) return readWebResponse(response).text();
  if (documentTypes.has(mediaType)) return getWebDocumentFile(response);
  throw new Error(
    "Unsupported snapshot content type. Use get_document_text for documents.",
  );
};

export const readWebResponse = (response: Response) => {
  let remainingBytes = MAX_WEB_RESPONSE_BYTES;
  const download = response.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        remainingBytes -= chunk.byteLength;
        if (remainingBytes < 0) {
          throw new Error(
            `Web MCP download exceeds ${MAX_WEB_RESPONSE_MIB} MiB`,
          );
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(download, {
    headers: { "content-type": response.headers.get("content-type") ?? "" },
  });
};

export const getWebDocumentFile = async (response: Response) => {
  const filename =
    new URL(response.url).pathname.split("/").at(-1) || "document";
  const blob = await readWebResponse(response).blob();
  return new File([blob], filename, { type: blob.type });
};

export const isTextContentType = (mediaType: string) =>
  mediaType.startsWith("text/") ||
  mediaType === "application/json" ||
  mediaType === "application/xml" ||
  mediaType.endsWith("+json") ||
  mediaType.endsWith("+xml");

const documentTypes = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);
