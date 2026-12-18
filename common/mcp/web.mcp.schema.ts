import type { JSONB } from "prostgles-types";
import { isDefined } from "../filterUtils";
import type { DBSSchema } from "../publishUtils";
import { getEntries } from "../utils";
import { documentsServiceInputSchemaMcpOptions } from "./documentsServiceInputSchema";

export const DEFAULT_WEB_FETCH_MAX_LENGTH = 5_000;
export const MAX_WEB_CONTENT_LENGTH = 50_000;
export const DEFAULT_WEB_FETCH_TIMEOUT_MS = 15_000;

export const webContentSliceSchema = (defaultMaxLength: number) =>
  ({
    start_index: {
      type: "integer",
      optional: true,
      description:
        "Starting index for slicing the returned content. Defaults to 0.",
    },
    max_length: {
      type: "integer",
      optional: true,
      description: `Maximum number of characters in the returned content slice. Defaults to ${defaultMaxLength} and is capped at ${MAX_WEB_CONTENT_LENGTH}.`,
    },
  }) as const;

export type WebContentSliceOptions = JSONB.GetObjectType<
  ReturnType<typeof webContentSliceSchema>
>;

export const webFetchFields = {
  url: {
    type: "string",
    description: "URL of the content to fetch",
  },
  method: {
    enum: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    optional: true,
    description: "HTTP method in raw mode. Defaults to GET.",
  },
  body: {
    type: "string",
    optional: true,
    description: "Request body for POST, PUT, or PATCH requests in raw mode.",
  },
  headers: {
    optional: true,
    description: "Additional HTTP request headers in raw mode.",
    record: {
      values: "string",
    },
  },
  ...webContentSliceSchema(DEFAULT_WEB_FETCH_MAX_LENGTH),
  timeout: {
    type: "integer",
    optional: true,
    description: `Maximum time in milliseconds to wait for the fetch operation. Defaults to ${DEFAULT_WEB_FETCH_TIMEOUT_MS}.`,
  },
} as const;

export const webMcpConfigSchema = {
  access: {
    renderWithComponent: "WebMcpConfig",
    type: {
      mode: {
        enum: ["allow", "deny", "unrestricted"],
        description:
          "Access control mode. 'allow' means only URLs matching the patterns in 'urls' are allowed. 'deny' means URLs matching the patterns are blocked. 'unrestricted' means no URL filtering or blockedSubnet check is applied.",
      },
      urls: {
        type: "string[]",
        description:
          "Match destinations by scheme, host and port. example.com and *.example.com also match subdomains. Use host:port for an exact host and port, * for all hosts, or https://* for all HTTPS hosts.",
      },
      blockInternalSubnets: {
        type: "boolean",
        optional: true,
        description:
          "If true, the server will block requests to IP addresses in common internal subnets (e.g., localhost, private network ranges) in addition to any user-defined blocked subnets. Defaults to true.",
      },
      internalSubnets: {
        optional: true,
        type: "string[]",
        description: "Additional blocked IP subnets in CIDR notation",
      },
    },
    defaultValue: {
      mode: "deny",
      urls: [],
      blockInternalSubnets: true,
      internalSubnets: [],
    },
  },
} as const;

export const webMcpSchema = {
  fetch: {
    description:
      "Fetches from a URL, with optional conversion for documents. DO NOT USE THIS TO FETCH WEBSITE HTML. Use the get_snapshot tool instead.",
    schema: {
      type: {
        ...webFetchFields,
        mode: {
          enum: ["raw", "convert"],
          optional: true,
          description:
            "Defaults to raw. raw = fetch raw content without conversion. convert = download with GET and attempt document conversion. Convert mode ignores method, body, and headers. Supported formats include txt, pdf, docx, pptx, jpg, png, and more.",
        },
      },
    },
    outputSchema: { type: "string" },
  },
  websearch: {
    description:
      "Performs a web search and return results. Powered by [SearXNG](https://docs.searxng.org/)",
    schema: {
      type: {
        q: {
          type: "string",
          description:
            'The search query. This string is passed to external search services. Supports service-specific syntax (e.g., "site:github.com SearXNG" for Google)',
        },
        categories: {
          type: "string",
          optional: true,
          description:
            "Comma-separated list of active search categories. Categories to search in (e.g., 'general,images,videos')",
        },
        engines: {
          type: "string",
          optional: true,
          description:
            "Comma-separated list of active search engines (e.g., 'google,bing,duckduckgo')",
        },
        language: {
          type: "string",
          optional: true,
          description:
            "Language code for the search results (e.g., 'en' for English, 'fr' for French)",
        },
        pageno: {
          type: "integer",
          optional: true,
          description: "Search result page number. Defaults to 1.",
        },
        time_range: {
          enum: ["day", "month", "year"],
          optional: true,
          description:
            "Time range filter for results ('day' = past day, 'month' = past month, 'year' = past year). Only supported by engines that implement time range filtering",
        },
      },
    },
    outputSchema: {
      arrayOfType: {
        title: "string",
        content: "string",
        url: "string",
        score: "number",
        category: "string",
        engine: "string",
        img_src: "string",
        thumbnail: "any",
        template: { optional: true, type: "any" },
        publishedDate: { optional: true, type: "any" },
        parsed_url: { optional: true, type: "any" },
        priority: { optional: true, type: "any" },
        engines: { optional: true, type: "any" },
        positions: { optional: true, type: "any" },
        pubdate: { optional: true, type: "any" },
      },
    },
  },
  get_snapshot: {
    description:
      "Get a web page snapshot or show text content such as JSON, XML, or CSV",
    schema: {
      type: {
        url: {
          type: "string",
          description: "URL of the page or text content to show",
        },
        ...webContentSliceSchema(MAX_WEB_CONTENT_LENGTH),
      },
    },
    outputSchema: {
      type: "string",
    },
  },
  get_document_text: {
    description: "Get text contents of a document",
    schema: {
      type: {
        ...documentsServiceInputSchemaMcpOptions,
        ...webContentSliceSchema(MAX_WEB_CONTENT_LENGTH),
        url: {
          type: "string",
        },
      },
    },
    outputSchema: {
      type: "string",
    },
  },
} as const;

export const getDefaultMcpConfig = (
  config_schema: DBSSchema["mcp_servers"]["config_schema"],
): DBSSchema["mcp_server_configs"]["config"] | undefined => {
  if (!config_schema) return;
  const defaultConfigEntries = getEntries(config_schema)
    .map(([key, schema]) => {
      if (schema.type === "local" && schema.defaultValue !== undefined) {
        return [key, schema.defaultValue] as const;
      }
    })
    .filter(isDefined);

  if (!defaultConfigEntries.length) {
    return;
  }
  const defaultConfig = Object.fromEntries(defaultConfigEntries);
  return {
    type: "local",
    value: defaultConfig,
  } satisfies DBSSchema["mcp_server_configs"]["config"];
};

export const GOOGLE_FAVICON_ENDPOINT = "https://www.google.com/s2/favicons";
export const GOOGLE_FAVICON_ENDPOINT_REDIRECT = "https://*.gstatic.com/";
