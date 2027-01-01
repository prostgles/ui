import React from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { preserveDisallowedHtmlAsText } from "./preserveDisallowedHtmlAsText";

const allowedTagNames = new Set<string>(defaultSchema.tagNames ?? []);

export const MarkdownRenderer = ({
  content,
  components,
}: {
  content: string;
  components: Components;
}) => (
  <Markdown
    remarkPlugins={[remarkGfm]}
    rehypePlugins={[
      rehypeRaw,
      preserveDisallowedHtmlAsText(content, allowedTagNames),
      rehypeSanitize,
    ]}
    components={components}
  >
    {content}
  </Markdown>
);

/* Only the bundled documentation can render raw HTML without sanitizing it. */
export const DocumentationMarkdown = ({ content }: { content: string }) => (
  <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
    {content}
  </Markdown>
);
