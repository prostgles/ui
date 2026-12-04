import {
  getDetailedGroupFilterFromTableFilter,
  getTableFilterFromDetailedGroupFilter,
} from "@common/filterUtils";
import {
  getUserInputFieldSchema,
  getUserInputJSONBValue,
  getUserInputValueFromJSONB,
} from "@common/mcp/getUserInputFieldSchema";
import Btn from "@components/Btn";
import { FlexRowWrap } from "@components/Flex";
import { FullscreenWrapper } from "@components/FullscreenWrapper/FullscreenWrapper";
import { JSONBSchema } from "@components/JSONBSchema/JSONBSchema";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { isObject } from "prostgles-types";
import React, { useState } from "react";
import { RenderFilter } from "src/dashboard/RenderFilter";
import type { useUserInput } from "./hooks/useUserInput";
import { UserInputFile } from "./UserInputFile";

export const UserInput = ({
  setUserInputValue,
  userInputValue,
  userInput,
  localFilter,
  setLocalFilter,
}: ReturnType<typeof useUserInput>) => {
  const { db, tables } = usePrgl();
  const [show, setShow] = useState(true);
  if (!userInput) return null;
  return (
    <FullscreenWrapper
      borderWrapperClassName="bt b-color w-full ta-start rounded-unset"
      data-command="UserInput"
      maxContentHeight={300}
      style={{ alignSelf: "stretch" }}
      title={
        <Btn
          size="small"
          title="Toggle"
          iconPosition="right"
          iconPath={show ? mdiChevronDown : mdiChevronUp}
          onClick={() => setShow(!show)}
        >
          Inputs
        </Btn>
      }
    >
      {show && (
        <FlexRowWrap className="p-1 o-auto">
          {Object.entries(userInput).map(([inputKey, inputItem]) => {
            const schema = getUserInputFieldSchema(inputItem);
            const currentValue =
              userInputValue[inputKey] === undefined ?
                schema.defaultValue
              : userInputValue[inputKey];
            const title =
              (inputItem.title || inputKey) +
              (inputItem.optional ? " (optional)" : "");
            const onChange = (newValue: unknown) => {
              setUserInputValue((previousValues) => ({
                ...previousValues,
                [inputKey]: newValue,
              }));
            };
            if ("accessMode" in inputItem) {
              return (
                <UserInputFile
                  key={inputKey}
                  inputItem={inputItem}
                  inputKey={inputKey}
                  currentValue={currentValue}
                  title={title}
                  labelStyle={userInputLabelStyle}
                  onChange={onChange}
                />
              );
            }
            if ("type" in inputItem && inputItem.type === "table-filter") {
              const getUserInputFilter = (value: unknown) => {
                if (value == null) return undefined;
                if (!isObject(value)) {
                  throw new Error("Expected a filter object");
                }
                return getDetailedGroupFilterFromTableFilter(value);
              };
              try {
                const filter =
                  localFilter[inputKey] ?? getUserInputFilter(currentValue);
                return (
                  <RenderFilter
                    key={inputKey}
                    title={title}
                    data-key={inputKey}
                    tableName={inputItem.tableName}
                    selectedColumns={undefined}
                    itemName="filter"
                    contextData={[]}
                    mode={{
                      children: "Edit filters",
                      variant: "faded",
                      label: {
                        label: title,
                        variant: "normal",
                        style: userInputLabelStyle,
                        className: "mb-p25",
                      },
                    }}
                    filter={filter}
                    onChange={(newFilter) => {
                      setLocalFilter((previousFilters) => ({
                        ...previousFilters,
                        [inputKey]: newFilter,
                      }));
                      onChange(
                        getTableFilterFromDetailedGroupFilter(newFilter),
                      );
                    }}
                  />
                );
              } catch {
                /* Use JSONBSchema below for filters the visual editor cannot parse. */
              }
            }
            return (
              <div key={inputKey} data-key={inputKey} className="max-w-full">
                <JSONBSchema
                  autofillLookups
                  db={db}
                  tables={tables}
                  schema={{ ...schema, title }}
                  value={getUserInputJSONBValue(inputItem, currentValue)}
                  nestingPath={[inputKey]}
                  debounceInputs={false}
                  labelStyle={userInputLabelStyle}
                  onChange={(newValue) => {
                    onChange(getUserInputValueFromJSONB(inputItem, newValue));
                  }}
                />
              </div>
            );
          })}
        </FlexRowWrap>
      )}
    </FullscreenWrapper>
  );
};

const userInputLabelStyle: React.CSSProperties = {
  fontSize: "14px",
  fontWeight: 400,
  lineHeight: "1em",
};
