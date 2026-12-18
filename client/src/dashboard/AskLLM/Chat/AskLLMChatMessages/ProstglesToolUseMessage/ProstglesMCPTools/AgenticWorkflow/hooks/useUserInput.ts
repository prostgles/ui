import type { UserInputDefinition } from "@common/mcp/userInputSchema";
import { useState } from "react";
import type { SingleGroupFilter } from "src/dashboard/AccessControl/OptionControllers/FilterControl";

export type UseAgenticWorkflowUserInputReturn = ReturnType<typeof useUserInput>;
export const useUserInput = (
  userInput: UserInputDefinition | undefined,
  lastValueUsed: Record<string, unknown> | undefined,
) => {
  const [editedUserInputValue, setUserInputValue] =
    useState<Record<string, unknown>>();
  const userInputValue = { ...lastValueUsed, ...editedUserInputValue };

  const [localFilter, setLocalFilter] = useState<
    Record<string, SingleGroupFilter>
  >({});

  return {
    userInput,
    userInputValue,
    setUserInputValue,
    localFilter,
    setLocalFilter,
  };
};
