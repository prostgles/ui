import {
  MAX_WEB_CONTENT_LENGTH,
  type WebContentSliceOptions,
} from "@common/mcp/web.mcp.schema";

export const getWebContentSlicer = (
  toolName: "fetch" | "get_snapshot" | "get_document_text",
  {
    start_index = 0,
    max_length = MAX_WEB_CONTENT_LENGTH,
  }: WebContentSliceOptions,
) => {
  if (!Number.isSafeInteger(start_index) || start_index < 0) {
    throw new Error("start_index must be a non-negative safe integer");
  }
  if (!Number.isSafeInteger(max_length) || max_length <= 0) {
    throw new Error("max_length must be a positive safe integer");
  }
  const maxLength = Math.min(max_length, MAX_WEB_CONTENT_LENGTH);

  return (content: string) => {
    if (start_index > 0 && start_index >= content.length) {
      return "<error>No more content available.</error>";
    }
    const sliced = content.slice(start_index, start_index + maxLength);
    const nextIndex = start_index + sliced.length;
    if (nextIndex < content.length) {
      return `${sliced}\n\n<error>Content truncated. Call the ${toolName} tool with a start_index of ${nextIndex} to get more content.</error>`;
    }
    return sliced;
  };
};
