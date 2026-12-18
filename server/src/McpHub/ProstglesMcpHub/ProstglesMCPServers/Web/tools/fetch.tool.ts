import type { ProstglesMcpServerTool } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServerTypes";
import { DEFAULT_WEB_FETCH_MAX_LENGTH } from "@common/mcp/web.mcp.schema";
import type { WebMcpDefinition } from "../Web.mcp";
import { fetchWithAccessCheck } from "../fetchWithAccessCheck";
import { getWebContentSlicer } from "../getWebContentSlicer";
import { readWebResponse } from "../readWebResponse";
import {
  downloadWebDocument,
  getWebDocumentText,
} from "./getDocumentText.tool";

export const fetchTool = (async (
  {
    mode = "raw",
    url,
    start_index,
    max_length = DEFAULT_WEB_FETCH_MAX_LENGTH,
    ...options
  },
  _: unknown,
  config,
) => {
  const slice = getWebContentSlicer("fetch", { start_index, max_length });
  if (mode === "raw") {
    return fetchWithAccessCheck(
      url,
      config,
      async (response) => slice(await readWebResponse(response).text()),
      options,
    );
  }

  const document = await downloadWebDocument(url, config, options.timeout);
  const text = await getWebDocumentText(document);
  return text ?
      slice(text)
    : "<error>Page failed to be fetched or converted</error>";
}) satisfies ProstglesMcpServerTool<WebMcpDefinition, "fetch">;
