import type { DBSSchema } from "@common/publishUtils";
import { isDeepStrictEqual } from "node:util";
import { isObject } from "prostgles-types";
import type { LLMMessageWithRole } from "./fetchLLMResponse";
import { getToolResultText } from "./getToolResultText";
import { getLlmMessageCost } from "./getLLMUsageCost";
import type { LLMParsedResponse } from "./parseLLMResponseObject";

export const openAIEndpoints = {
  responses: "https://api.openai.com/v1/responses",
  chatCompletions: "https://api.openai.com/v1/chat/completions",
} as const;

type OutputMessage = {
  type: "message";
  role: "assistant";
  phase?: "commentary" | "final_answer" | null;
  content: (
    { type: "output_text"; text: string } | { type: "refusal"; refusal: string }
  )[];
};

export type OpenAIResponse = {
  id: string;
  status: string;
  incomplete_details?: { reason: string } | null;
  output: (
    | {
        type: "reasoning";
        id: string;
        summary: { type: "summary_text"; text: string }[];
        encrypted_content: string;
      }
    | OutputMessage
    | {
        type: "function_call";
        call_id: string;
        name: string;
        arguments: string;
      }
  )[];
  usage: {
    input_tokens: number;
    input_tokens_details?: {
      cached_tokens: number;
      cache_write_tokens?: number;
      cache_write_tokens_details?: { ttl_12h_tokens?: number };
    };
    output_tokens: number;
    total_tokens: number;
  } | null;
};

export const parseOpenAIResponse = (
  response: OpenAIResponse,
  model: DBSSchema["llm_models"],
): LLMParsedResponse => {
  const { id, status, incomplete_details, output, usage } = response;
  const content: LLMMessageWithRole["content"] = [];
  for (const item of output) {
    if (item.type === "reasoning") continue;
    if (item.type === "message") {
      const text = getOutputText(item);
      if (text.trim()) content.push({ type: "text", text });
    } else if (status === "completed") {
      const input: unknown = JSON.parse(item.arguments);
      if (!isObject(input))
        throw new Error(`Expected object arguments for ${item.name}`);
      content.push({
        type: "tool_use",
        id: item.call_id,
        name: item.name,
        input,
      });
    }
  }
  if (!content.length && status !== "completed") {
    content.push({
      type: "text",
      text: `OpenAI response ${status}: ${incomplete_details?.reason ?? status}`,
    });
  }
  const cachedTokens = usage?.input_tokens_details?.cached_tokens ?? 0;
  const cacheWriteTokens = usage?.input_tokens_details?.cache_write_tokens ?? 0;
  return {
    responseData: response,
    content,
    meta: {
      id,
      status,
      usage,
      openAIOutput: status === "completed" ? output : undefined,
      native_finish_reason: incomplete_details?.reason,
    },
    total_tokens: usage?.total_tokens,
    cost:
      usage ?
        getLlmMessageCost(model, {
          inputTokens: usage.input_tokens - cachedTokens - cacheWriteTokens,
          cacheReadTokens: cachedTokens,
          cacheWriteTokens,
          cacheWrite12hTokens:
            usage.input_tokens_details?.cache_write_tokens_details
              ?.ttl_12h_tokens,
          outputTokens: usage.output_tokens,
        })
      : undefined,
  };
};

const getOutputText = (message: OutputMessage) =>
  message.content
    .map((part) => (part.type === "refusal" ? part.refusal : part.text))
    .join("\n");

type InputImage = { type: "input_image"; image_url: string };
type InputMessage = {
  type: "message";
  role: "user" | "system" | "assistant";
  content: string | InputImage[];
};
type InputItem =
  | OpenAIResponse["output"][number]
  | InputMessage
  | {
      type: "function_call_output";
      call_id: string;
      output: string;
    };

export const getOpenAIResponsesInput = ({
  role,
  content,
  openAIOutput,
}: LLMMessageWithRole): InputItem[] => {
  const input = content.map((part): InputItem => {
    if ("text" in part) {
      return {
        type: "message",
        role: role === "model" ? "assistant" : role,
        content: part.text,
      };
    }
    if (part.type === "tool_use") {
      return {
        type: "function_call",
        call_id: part.id,
        name: part.name,
        arguments: JSON.stringify(part.input ?? {}),
      };
    }
    if (part.type === "tool_result") {
      const output = getToolResultText(part.content);
      return {
        type: "function_call_output",
        call_id: part.tool_use_id,
        output: part.is_error ? `Tool error: ${output}` : output,
      };
    }
    if (part.type === "image") {
      return {
        type: "message",
        role: "user",
        content: [
          {
            type: "input_image",
            image_url: asDataUrl(part.source.media_type, part.source.data),
          },
        ],
      };
    }
    throw new Error(`Unsupported OpenAI attachment: ${part.source.media_type}`);
  });
  if (!openAIOutput || role !== "assistant") return input;

  /* Preserve the exact output order and argument strings across JSONB storage and UI sorting. */
  const texts = content
    .filter((part) => part.type === "text" && "text" in part)
    .values();
  const replay: InputItem[] = [];
  let matched = 0;
  for (const item of openAIOutput) {
    if (item.type === "reasoning") {
      replay.push(item);
      continue;
    }
    if (item.type === "message") {
      const text = getOutputText(item);
      if (text.trim()) {
        if (texts.next().value?.text !== text) return input;
        matched++;
      }
      replay.push(item);
    } else {
      const call = content.find(
        (part) => part.type === "tool_use" && part.id === item.call_id,
      );
      if (call?.type !== "tool_use" || call.name !== item.name) return input;
      replay.push(
        isDeepStrictEqual(call.input, JSON.parse(item.arguments)) ? item : (
          { ...item, arguments: JSON.stringify(call.input ?? {}) }
        ),
      );
      matched++;
    }
  }
  return matched === content.length ? replay : input;
};

const asDataUrl = (mimeType: string, data: string) =>
  data.startsWith("data:") ? data : `data:${mimeType};base64,${data}`;

export const getOpenAIResponsesOptions = (
  options: NonNullable<DBSSchema["llm_chats"]["extra_body"]>,
) => {
  const { max_completion_tokens, reasoning } = options;
  return {
    ...(max_completion_tokens !== undefined && {
      max_output_tokens: max_completion_tokens,
    }),
    ...(reasoning && "effort" in reasoning && { reasoning }),
    ...(options.temperature !== undefined && {
      temperature: options.temperature,
    }),
    ...(options.response_format && {
      text: {
        format: {
          type:
            options.response_format === "json" ?
              "json_object"
            : options.response_format,
        },
      },
    }),
  };
};
