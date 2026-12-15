import { classOverride, type DivProps } from "@components/Flex";
import { lazyComponent } from "@components/lazyComponent";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";
import React from "react";
import type { Components, ExtraProps } from "react-markdown";
import "./Marked.css";
import Btn from "@components/Btn";
import PopupMenu from "@components/PopupMenu";
import { mdiEye } from "@mdi/js";

const MarkdownRenderer = lazyComponent(
  async () => (await import("./MarkdownRenderer")).MarkdownRenderer,
);

type P = {
  content: string;
  components?: Components;
} & DivProps;

export const MarkdownWithPlugins = ({
  content,
  components,
  ...divProps
}: P) => {
  return (
    <ScrollFade
      {...divProps}
      className={classOverride(
        "Marked MarkdownWithPlugins flex-col o-auto min-w-0 max-w-full ta-start",
        divProps.className,
      )}
    >
      <MarkdownRenderer
        content={content}
        components={{
          pre: React.Fragment,
          a: MarkdownAnchor,
          ...components,
        }}
      />
    </ScrollFade>
  );
};

export const MarkdownWithPluginsPopupBtn = (props: P) => {
  return (
    <PopupMenu
      title="Parsed document"
      positioning="fullscreen"
      onClickClose={false}
      className="max-w-full"
      button={
        <Btn
          className="max-w-full"
          iconPath={mdiEye}
          color="action"
          variant="faded"
        >
          Show text
        </Btn>
      }
    >
      <MarkdownWithPlugins {...props} />
    </PopupMenu>
  );
};

export const MarkdownAnchor = ({
  node,
  ...props
}: React.ComponentProps<"a"> & ExtraProps) => (
  <a
    {...props}
    className="link"
    target={props.href?.startsWith("#") ? undefined : "_blank"}
    rel={props.href?.startsWith("#") ? undefined : "noreferrer"}
  />
);
