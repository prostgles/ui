import type { documentsServiceInputSchema } from "@common/mcp/documentsServiceInputSchema";
import { CONVERT_DOCUMENT_DEFAULT_OPTIONS } from "@src/ServiceManager/services/documents/documents.service";
import type { JSONB } from "prostgles-types";
import type { ProstglesMcpServerTool } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServerTypes";
import type { WebMcpDefinition } from "../Web.mcp";
import { getServiceManager } from "@src/ServiceManager/getServiceManager";
import { fetchWithAccessCheck } from "../fetchWithAccessCheck";
import { getWebContentSlicer } from "../getWebContentSlicer";
import { getWebDocumentFile } from "../readWebResponse";

type WebDocumentOptions = Partial<
  JSONB.GetType<typeof documentsServiceInputSchema>
>;

export const getDocumentTextTool = (async (
  { url, start_index, max_length, ...options },
  _: unknown,
  config,
) => {
  const sliceContent = getWebContentSlicer("get_document_text", {
    start_index,
    max_length,
  });
  const document = await downloadWebDocument(url, config);
  return sliceContent(await getWebDocumentText(document, options));
}) satisfies ProstglesMcpServerTool<WebMcpDefinition, "get_document_text">;

export const downloadWebDocument = (
  url: string,
  config: Parameters<typeof fetchWithAccessCheck>[1],
  timeout?: number,
) => fetchWithAccessCheck(url, config, getWebDocumentFile, { timeout });

export const getWebDocumentText = async (
  file: File,
  options: WebDocumentOptions = {},
) => {
  const docsService =
    await getServiceManager().getServiceWithRetries("documents");
  const result = await docsService.endpoints["/v1/convert/file"]({
    files: [file],
    ...CONVERT_DOCUMENT_DEFAULT_OPTIONS,
    ...options,
  });
  const {
    text_content,
    doctags_content,
    html_content,
    md_content,
    json_content,
  } = result.document;
  return (
    text_content ||
    md_content ||
    html_content ||
    doctags_content ||
    (json_content ? JSON.stringify(json_content) : "")
  );
};
