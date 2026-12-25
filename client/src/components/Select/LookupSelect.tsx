import { useDeepCompareMemoize, usePromise } from "prostgles-client";
import React, { useEffect, useRef } from "react";
import {
  Select,
  type FullOption,
  type OptionKey,
  type SelectProps,
} from "./Select";

type Props<Key extends OptionKey> = Omit<
  SelectProps<Key, boolean, boolean>,
  "onChange"
> & {
  fullOptions: readonly FullOption<Key>[];
  autofill: boolean;
  onChange: (selection: Key | Key[] | undefined) => void;
  onAutofill?: (key: NonNullable<Key>) => void;
};

export const LookupSelect = <Key extends OptionKey>({
  autofill,
  onAutofill,
  ...props
}: Props<Key>) => {
  const { value, multiSelect, fullOptions, onChange } = props;
  const hasBeenSet = useRef(false);
  useEffect(() => {
    if (value !== undefined) {
      hasBeenSet.current = true;
    }
    const [option] = fullOptions;
    if (
      !autofill ||
      hasBeenSet.current ||
      fullOptions.length !== 1 ||
      option?.key == null
    )
      return;

    hasBeenSet.current = true;
    if (onAutofill) onAutofill(option.key);
    else onChange(multiSelect ? [option.key] : option.key);
  }, [autofill, value, multiSelect, fullOptions, onChange, onAutofill]);
  return <Select {...props} />;
};

export const useLookupOptions = <Params extends { term: string }, Option>(
  fetchOptions: (params: Params) => Promise<LookupOptions<Option>>,
  params: Params,
) => {
  const request = useDeepCompareMemoize(params);
  const result = usePromise(
    async () => ({
      ...(await fetchOptions(request)),
      request,
    }),
    [fetchOptions, request],
  );
  return {
    options: result?.options,
    canAutofill:
      !request.term && result?.request === request && result.canAutofill,
  };
};

export type LookupOptions<Option> = { options: Option[]; canAutofill: boolean };
