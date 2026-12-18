import { getProperty } from "@common/utils";
import {
  RecordReferenceAnchor,
  type RecordReferenceMessage,
} from "./RecordReferenceAnchor";
import {
  MarkdownAnchor,
  MarkdownWithPlugins,
} from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import React, { useCallback } from "react";
import { type DivProps } from "../Flex";
import {
  MonacoCodeInMarkdown,
  type MonacoCodeInMarkdownProps,
} from "./MonacoCodeInMarkdown/MonacoCodeInMarkdown";

export type MarkedProps = DivProps &
  Pick<
    MonacoCodeInMarkdownProps,
    "codeHeader" | "sqlHandler" | "loadedSuggestions"
  > & {
    content: string;
    message?: RecordReferenceMessage;
  };

export const Marked = (props: MarkedProps) => {
  const {
    content,
    codeHeader,
    sqlHandler,
    loadedSuggestions,
    message,
    ...divProps
  } = props;

  const CodeComponent = useCallback(
    ({
      node,
      className,
      ...props
    }: React.DetailedHTMLProps<
      React.HTMLAttributes<HTMLElement>,
      HTMLElement
    > & { node?: any }) => {
      const match = /language-(\w+)/.exec(className || "");
      const language = match ? match[1] : "";
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      const codeString = props.children?.toString() ?? "";

      if (!codeString || !className || !language || language === "markdown") {
        const isSingleWord =
          !codeString.includes("\n") && !codeString.includes(" ");

        if (isSingleWord) {
          <code {...props} />;
        }
        return (
          <code {...props} style={{ ...props.style, whiteSpace: "pre-line" }} />
        );
      }

      const shortenedMap = {
        tsx: "typescript",
        ts: "typescript",
        js: "javascript",
        py: "python",
      };

      return (
        <MonacoCodeInMarkdown
          key={codeString}
          codeHeader={codeHeader}
          language={getProperty(shortenedMap, language) ?? language}
          codeString={codeString}
          sqlHandler={sqlHandler}
          loadedSuggestions={loadedSuggestions}
        />
      );
    },
    [codeHeader, sqlHandler, loadedSuggestions],
  );

  return (
    <MarkdownWithPlugins
      {...divProps}
      components={{
        code: CodeComponent,
        a: (anchor) => {
          const { href, children } = anchor;
          if (message && href?.startsWith("#")) {
            return (
              <RecordReferenceAnchor message={message} href={href}>
                {children}
              </RecordReferenceAnchor>
            );
          }
          return <MarkdownAnchor {...anchor} />;
        },
      }}
      content={content}
    />
  );
};
