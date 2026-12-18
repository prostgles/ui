import { workflowInputsDisabled } from "@common/mcp/userInputSchema";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type { UserInputItem } from "@common/mcp/userInputSchema";
import Btn from "@components/Btn";
import { FileTree } from "@components/FileTree/FileTree";
import { FlexCol, FlexRow } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import { Label } from "@components/Label";
import PopupMenu from "@components/PopupMenu";
import { mdiClose, mdiFileDocument, mdiFolderOutline } from "@mdi/js";
import React from "react";

export const UserInputFile = ({
  inputItem,
  inputKey,
  currentValue: rawValue,
  title,
  labelStyle,
  onChange,
}: {
  inputItem: Extract<UserInputItem, { accessMode: string }>;
  inputKey: string;
  currentValue: unknown;
  title: string;
  labelStyle: React.CSSProperties;
  onChange: (value: unknown) => void;
}) => {
  const { serverState } = usePrgl();
  if (!serverState.isElectron && !serverState.workflowFileInputsEnabled) {
    return <InfoRow>{workflowInputsDisabled}</InfoRow>;
  }
  const currentValue =
    typeof rawValue === "string" ? rawValue
    : Array.isArray(rawValue) ?
      rawValue.filter((value): value is string => typeof value === "string")
    : undefined;
  const type =
    inputItem.type.includes("file-or-folder") ? "all"
    : inputItem.type.includes("folder") ? "directory"
    : "file";
  const isMultiple = inputItem.type.endsWith("-paths");
  return (
    <PopupMenu
      title={title}
      headerRightContent={
        <InfoRow
          className="p-p5 mr-p5"
          color={inputItem.accessMode === "read-write" ? "danger" : undefined}
        >
          {inputItem.accessMode === "read-write" ?
            "Read-Write Access"
          : "Read-Only Access"}
        </InfoRow>
      }
      positioning="center"
      clickCatchStyle={{ opacity: 1 }}
      onClickClose={false}
      footerButtons={[
        {
          label: "Done",
          color: "action",
          onClickClose: true,
          variant: "filled",
          "data-command": "UserInput.Done",
          className: "ml-auto",
        },
      ]}
      button={
        <FlexCol className="gap-0">
          <Label
            variant="normal"
            label={
              title +
              (inputItem.accessMode === "read-write" ?
                " (Read-Write)"
              : " (Read-Only)")
            }
            style={{
              ...labelStyle,
              color: "var(--text-1)",
              marginBottom: "0.25em",
            }}
          />
          <FlexRow className="gap-p25">
            <Btn
              variant="faded"
              data-key={inputKey}
              iconPath={type === "file" ? mdiFileDocument : mdiFolderOutline}
              color={
                !currentValue ? undefined
                : inputItem.accessMode === "read-write" ?
                  "danger"
                : "action"
              }
            >
              {currentValue ||
                (type === "all" ? "Select..."
                : type === "directory" ? "Select folder..."
                : "Select file...")}
            </Btn>
            {Boolean(currentValue) && (
              <Btn
                variant="icon"
                iconPath={mdiClose}
                title="Clear"
                onClick={(event) => {
                  event.stopPropagation();
                  onChange(undefined);
                }}
              />
            )}
          </FlexRow>
        </FlexCol>
      }
      render={(pClose) => (
        <FileTree
          rootPath={
            typeof currentValue === "string" ?
              currentValue.split("/").slice(0, -1).join("/")
            : undefined
          }
          {...(isMultiple ?
            {
              mode: "pick-multiple",
              value: Array.isArray(currentValue) ? currentValue : undefined,
            }
          : {
              mode: "pick-one",
              value:
                typeof currentValue === "string" ? currentValue : undefined,
            })}
          type={type}
          onChange={(newValue: string | string[] | undefined) => {
            onChange(newValue);
            if (!isMultiple) {
              pClose();
            }
          }}
        />
      )}
    />
  );
};
