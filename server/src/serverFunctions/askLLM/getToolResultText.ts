import { filterArr } from "@common/llmUtils";
import type { LLMMessage } from "./askLLM";

export const getToolResultText = (
  content: Extract<LLMMessage[number], { type: "tool_result" }>["content"],
) =>
  typeof content === "string" ? content : (
    filterArr(content, { type: "text" as const })
      .map((part) => part.text)
      .join("\n")
  );
