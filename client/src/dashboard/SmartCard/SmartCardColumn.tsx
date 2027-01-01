import React from "react";
import { classOverride } from "@components/Flex";
import { Label } from "@components/Label";
import type { ParsedFieldConfig } from "./SmartCard";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";

type SmartCardColumnProps = {
  className?: string;
  style?: React.CSSProperties;
  labelText: string | undefined | null;
  info: React.ReactNode | undefined;
  labelTitle: string | undefined;
  valueNode: React.ReactNode;
  renderMode: Exclude<ParsedFieldConfig["renderMode"], "full" | undefined>;
};
export const SmartCardColumn = ({
  labelText,
  className,
  style,
  info,
  labelTitle,
  valueNode,
  renderMode,
}: SmartCardColumnProps) => {
  const valueNodeWrapped = renderMode === "value";
  return (
    <div
      className={classOverride(
        "SmartCardCol flex-col gap-p25 o-auto ai-start text-1 ta-left max-w-full ",
        className,
      )}
      style={{ maxHeight: "250px", ...style }}
    >
      {Boolean(labelText?.length) && (
        <Label
          size="small"
          variant="normal"
          title={labelTitle}
          info={info}
          style={{ opacity: 0.7 }}
        >
          {labelText}
        </Label>
      )}
      {valueNodeWrapped ?
        <ScrollFade className="CardFieldValue font-16 text-0 o-auto max-w-full">
          {valueNode}
        </ScrollFade>
      : valueNode}
    </div>
  );
};
