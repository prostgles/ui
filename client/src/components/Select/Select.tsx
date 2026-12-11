import { sliceText } from "@common/utils";
import React from "react";
import type { TestSelectors } from "../../Testing";
import RTComp from "../../dashboard/RTComp";
import type { BtnProps } from "../Btn";
import Btn, { getButtonFontSize } from "../Btn";
import Chip from "../Chip";
import { generateUniqueID } from "../FileInput/FileInput";
import { FlexCol, FlexRow } from "../Flex";
import { Icon } from "../Icon/Icon";
import type { LabelProps } from "../Label";
import { Label } from "../Label";
import Popup from "../Popup/Popup";
import type {
  SearchListItem,
  SearchListItemContent,
  SearchListProps,
} from "../SearchList/SearchList";
import { SearchList } from "../SearchList/SearchList";
import "./Select.css";
import { SelectTriggerButton } from "./SelectTriggerButton";

export const SELECT_SEARCH_THRESHOLD = 15;

export type OptionKey = string | number | boolean | Date | null | undefined;
export type FullOption<O extends OptionKey = string> = Pick<
  SearchListItem,
  "ranking" | "parentLabels"
> & {
  key: O;
  label?: string | React.ReactElement;
  subLabel?: string;
  checked?: boolean;
  disabledInfo?: string;
  rightContent?: React.ReactNode;
} & Pick<SearchListItemContent, "contentTop" | "iconLeft"> &
  TestSelectors &
  (
    | {
        iconPath?: string;
        leftContent?: undefined;
      }
    | {
        iconPath?: undefined;
        leftContent?: React.ReactNode;
      }
  );

type E =
  | React.MouseEvent<HTMLDivElement, MouseEvent>
  | React.MouseEvent<HTMLButtonElement, MouseEvent>
  | React.MouseEvent<HTMLLIElement, MouseEvent>
  | React.KeyboardEvent<HTMLLIElement>
  | React.KeyboardEvent<HTMLButtonElement>
  | React.ChangeEvent<HTMLInputElement>
  | React.ChangeEvent<HTMLSelectElement>
  | React.KeyboardEvent
  | React.ChangeEvent
  | KeyboardEvent;

type ApplyOptionality<Optional extends boolean, T> =
  Optional extends true ? T | undefined : T;

export type SelectValueFromProps<
  O extends OptionKey,
  Multi extends boolean,
  Optional extends boolean,
> = ApplyOptionality<Optional, Multi extends true ? O[] : O>;

export type SelectProps<
  O extends OptionKey,
  Multi extends boolean = false,
  Optional extends boolean = false,
> = TestSelectors & {
  onChange:
    | undefined
    | ((
        val: SelectValueFromProps<O, Multi, Optional>,
        e: E,
        option: FullOption<O> | undefined,
      ) => void);
  onSearch?: (term: string) => void;
  onOpen?: (buttonAnchorEl: HTMLButtonElement) => void;
  onClose?: VoidFunction;
  name?: string;
  value?: any;
  style?: React.CSSProperties;
  className?: string;
  id?: string;
  label?: string | Pick<LabelProps, "label" | "info">;
  /**
   * If true then will show the selected option sublabel underneath
   */
  showSelectedSublabel?: boolean;
  showSelected?: "icon" | "fullOption";
  title?: string;
  placeholder?: string;
  variant?:
    | "search-list-only"
    | "div"
    | "chips-lg"
    | "button-group"
    | "button-group-vertical";
  multiSelect?: Multi;
  labelAsValue?: boolean;
  emptyLabel?: string;
  asRow?: boolean;
  iconPath?: string;
  size?: "small";
  btnProps?: BtnProps<void>;
  /**
   * Number of rows to slice from result
   */
  limit?: number;
  noSearchLimit?: number;

  showTop?: number;
  sliceMax?: number;

  disabledInfo?: string;
  optional?: Optional;
  nullable?: boolean;
  endOfResultsContent?: SearchListProps["endOfResultsContent"];
} & (
    | {
        options: readonly O[];
      }
    | {
        fullOptions: readonly FullOption<O>[];
      }
  );

export type SelectState = {
  popupAnchor: HTMLElement | null;
  defaultSearch?: string;

  /**
   * With static options, defer onChange until close to keep items from moving.
   */
  multiSelection?: unknown[];
  fixedBtnWidth?: number;
};

export class Select<
  O extends OptionKey,
  Multi extends boolean = false,
  Optional extends boolean = false,
> extends RTComp<SelectProps<O, Multi, Optional>, SelectState> {
  state: SelectState = {
    popupAnchor: null,
    defaultSearch: undefined,
  };

  btnRef?: HTMLButtonElement;

  id = generateUniqueID();

  render() {
    const {
      onChange: onChangeFromProps,
      className = "",
      value: valueFromProps,
      id = this.id,
      style = {},
      label,
      variant = "div",
      onSearch,
      noSearchLimit = SELECT_SEARCH_THRESHOLD,
      endOfResultsContent,
      multiSelect,
      asRow,
      limit,
      showTop = 3,
      sliceMax = 150,
      disabledInfo,
      optional,
      showSelectedSublabel = false,
      placeholder = "Search...",
    } = this.props;

    const value = this.state.multiSelection ?? valueFromProps;

    let fullOptions: FullOption[] = [];

    if ("options" in this.props) {
      fullOptions = this.props.options.map(
        (key) =>
          ({
            key,
            label: key,
            ...(multiSelect ?
              {
                checked: Boolean(value && value.includes(key)),
              }
            : {}),
          }) as FullOption,
      );
    } else {
      if (
        this.props.value &&
        this.props.fullOptions.some((d) => typeof d.checked === "boolean")
      ) {
        console.warn(
          "fullOptions checked AND value provided to Select",
          this.props.fullOptions,
        );
      }
      fullOptions = (this.props.fullOptions as any as FullOption[]).map(
        (o) => ({
          ...o,
          label: o.label ?? (o.key as OptionKey)?.toString(),
          ...(multiSelect && !("checked" in o) ?
            {
              checked: Boolean(value && (value as OptionKey[]).includes(o.key)),
            }
          : {}),
        }),
      );
    }

    fullOptions = fullOptions
      .map((o) => ({
        ...o,
        label: o.label ?? ((o.label as any) === null ? "NULL" : ""),
      }))
      .toSorted((a, b) => {
        if (!onSearch && fullOptions.length < noSearchLimit) {
          return 0;
        }
        /** Bring selected first */
        if (multiSelect) {
          if (a.checked && !b.checked) return -1;
          if (!a.checked && b.checked) return 1;
        } else {
          if (a.key === value) return -1;
          if (b.key === value) return 1;
        }
        return 0;
      });

    const nonUniqueKey = (() => {
      const seen = new Set();
      for (const fo of fullOptions) {
        if (seen.has(fo.key)) {
          return fo.key;
        }
        seen.add(fo.key);
      }
    })();

    type OptionType = SelectValueFromProps<O, Multi, Optional>;

    const selectStyle: React.CSSProperties =
      !label ?
        {
          ...style,
        }
      : {};
    const selectClass =
      !label ?
        disabledInfo ? " disabled "
        : ""
      : "";
    let selectedFullOptions: typeof fullOptions = [];

    const onChange: typeof onChangeFromProps =
      onChangeFromProps &&
      ((newValue, e: E) => {
        if (JSON.stringify(value) === JSON.stringify(newValue)) {
          return;
        }

        /* Remote searches need current selections to retain them in new results. */
        if (Array.isArray(newValue) && this.state.popupAnchor && !onSearch) {
          this.setState({ multiSelection: newValue });
        } else {
          onChangeFromProps(
            newValue,
            e,
            Array.isArray(newValue) ? undefined : (
              (fullOptions.find((fo) => fo.key === newValue) as
                FullOption<O> | undefined)
            ),
          );
        }
      });
    const toggleOne =
      onChange &&
      ((key: string, e: E) => {
        if (multiSelect) {
          const selected =
            Array.isArray(value) ? value : (
              fullOptions
                .filter((option) => option.checked)
                .map((option) => option.key)
            );
          if (selected.includes(key)) {
            onChange(
              selected.filter((k) => k !== key) as OptionType,
              e,
              undefined,
            );
          } else {
            onChange([...selected, key] as OptionType, e, undefined);
          }
        } else {
          onChange(
            key as OptionType,
            e,
            fullOptions.find((fo) => fo.key === key) as
              FullOption<O> | undefined,
          );
        }
      });

    let select: React.ReactNode = null;
    const { popupAnchor, defaultSearch, fixedBtnWidth } = this.state;

    const closeDropDown = (e: E) => {
      this.props.onSearch?.("");
      if (this.state.multiSelection && onChangeFromProps) {
        onChangeFromProps(
          this.state.multiSelection as OptionType,
          e,
          undefined,
        );
      }
      this.setState({
        popupAnchor: null,
        multiSelection: undefined,
        fixedBtnWidth: undefined,
        defaultSearch: "",
      });
      /** Maintain the same form element focused for convenience */
      setTimeout(() => {
        if (document.activeElement !== document.body) {
          this.btnRef?.focus();
        }
      }, 2);
    };

    let btnLabel: string | undefined = "Select...";
    if (Array.isArray(value)) {
      if (value.length) {
        selectedFullOptions = fullOptions.filter((o) => value.includes(o.key));
        const labels = selectedFullOptions.map(
          (o) => (o.label as string) || (o.key as OptionKey),
        );
        const firstValues = labels
          .map((v) =>
            sliceText((v === null ? "NULL" : v)?.toString(), sliceMax),
          )
          .slice(0, showTop)
          .join(", ");
        btnLabel =
          firstValues +
          (labels.length > showTop ? ` + ${labels.length - showTop}` : "");
      }
    } else {
      selectedFullOptions = fullOptions.filter((o) => o.key === value);
      btnLabel = fullOptions.find((o) => o.key === value)?.label ?? value;
    }

    const chipMode = variant === "chips-lg";
    const trigger = (
      <SelectTriggerButton
        {...this.props}
        setRef={(r) => {
          this.btnRef = r;
        }}
        selectedFullOptions={selectedFullOptions}
        onChange={onChange}
        optional={optional}
        selectClass={selectClass}
        chipMode={chipMode}
        fixedBtnWidth={fixedBtnWidth}
        fullOptions={fullOptions}
        selectStyle={selectStyle}
        multiSelection={this.state.multiSelection}
        popupAnchor={popupAnchor}
        onPress={(btn, defaultSearch) => {
          const maxBtnWidth = btn.getBoundingClientRect().width;
          this.props.onOpen?.(btn);
          this.setState({
            popupAnchor: btn,
            defaultSearch,
            fixedBtnWidth: maxBtnWidth,
          });
        }}
        btnLabel={btnLabel}
        disabledInfo={
          nonUniqueKey ? `Duplicate key: ${nonUniqueKey}` : disabledInfo
        }
      />
    );
    let chips: React.ReactNode = null;
    if (chipMode) {
      const chipValues =
        multiSelect && popupAnchor ?
          fullOptions.filter((v) => {
            return (
              Array.isArray(this.props.value) &&
              this.props.value.includes(v.key)
            );
          })
        : selectedFullOptions;
      chips = (
        <div
          className={"Select_Chips flex-row-wrap gap-p5 ai-center " + className}
          style={style}
        >
          {chipValues.map(({ key, label }) => (
            <Chip
              key={key}
              color="blue"
              style={{
                fontSize: this.props.size === "small" ? "14px" : "18px",
                ...(this.props.size === "small" && {
                  padding: "4px 8px",
                  minHeight: "var(--small-control-size)",
                  boxSizing: "border-box",
                }),
              }}
              onDelete={
                toggleOne &&
                ((e) => {
                  toggleOne(key, e);
                })
              }
            >
              {label ?? key}
            </Chip>
          ))}
          {trigger}
        </div>
      );
    }

    const searchList = (
      <SearchList
        id={id}
        checkboxVariant={multiSelect ? "micro" : undefined}
        roundedItems={variant === "search-list-only"}
        style={{
          maxHeight: "500px",
          ...(variant === "button-group-vertical" && {
            border: "1px solid var(--b-color)",
            borderRadius: "var(--rounded)",
          }),
        }}
        // searchStyle={variant === "search-list-only" ? {} : { margin: "0.5em" }}
        placeholder={placeholder}
        defaultSearch={defaultSearch}
        noSearchLimit={noSearchLimit}
        data-command={this.props["data-command"]}
        data-key={this.props["data-key"]}
        autoFocus={true}
        // noSearch={!onSearch && options.length < 15}
        endOfResultsContent={endOfResultsContent}
        onSearch={onSearch}
        onMultiToggle={
          multiSelect && onChange ?
            (items, e) => {
              onChange(
                items.filter((d) => d.checked).map((d) => d.key) as OptionType,
                e,
                undefined,
              );
            }
          : undefined
        }
        onChange={
          multiSelect || !onChange ? undefined : (
            (onChange as (
              val: Multi extends true ? OptionKey[] : OptionKey,
              e: any,
            ) => void)
          )
        }
        limit={limit}
        items={fullOptions.map(
          ({
            key,
            label,
            subLabel,
            checked,
            disabledInfo,
            ranking,
            iconPath,
            leftContent,
            rightContent,
            ...selectorProps
          }) => {
            return {
              key: key as OptionKey,
              label,
              subLabel,
              ranking,
              iconLeft:
                iconPath ?
                  {
                    type: "Icon",
                    path: iconPath,
                  }
                : undefined,
              contentLeft: iconPath ? undefined : leftContent,
              contentRight: rightContent,
              styles: {
                subLabel: {
                  whiteSpace: "pre-wrap",
                },
              },
              onPress:
                toggleOne &&
                ((e) => {
                  toggleOne(key, e);
                  if (!multiSelect) {
                    closeDropDown(e);
                  }
                }),
              selected: key === value,
              checked,
              disabledInfo,
              ...selectorProps,
            } satisfies SearchListItem;
          },
        )}
      />
    );

    if (variant === "search-list-only") {
      return searchList;
    }

    const labelProps = typeof label === "string" ? { label } : label;
    const labelNode = (
      <Label
        {...labelProps}
        // htmlFor={id}
        variant="normal"
        style={{
          fontSize: getButtonFontSize(
            this.props.btnProps?.size ?? this.props.size,
          ),
          lineHeight: "1em",
        }}
      />
    );
    if (variant === "button-group-vertical") {
      return (
        <FlexCol className="gap-p25">
          {labelNode}
          {searchList}
        </FlexCol>
      );
    }
    if (variant === "button-group") {
      select = (
        <FlexRow className="rounded gap-0 b b-color">
          {fullOptions.map((fullOption, index) => {
            const hasPrevItem = index > 0;
            const hasNextItem = index < fullOptions.length - 1;
            const { key, label, disabledInfo, ...otherProps } = fullOption;
            return (
              <Btn
                key={key}
                data-key={otherProps["data-key"] ?? key}
                style={{
                  ...(hasPrevItem && {
                    borderTopLeftRadius: 0,
                    borderBottomLeftRadius: 0,
                  }),
                  ...(hasNextItem && {
                    borderTopRightRadius: 0,
                    borderBottomRightRadius: 0,
                  }),
                }}
                color="default"
                size={this.props.size}
                variant={value === key ? "faded" : undefined}
                disabledInfo={disabledInfo}
                onClick={(e) => {
                  //@ts-ignore
                  onChange(key, e, fullOption);
                }}
                value={key.toString()}
              >
                {label ?? key}
              </Btn>
            );
          })}
        </FlexRow>
      );
    } else {
      select = (
        <>
          {chips || trigger}
          {popupAnchor && (
            <Popup
              rootStyle={{
                padding: 0,
                maxWidth: "min(99vw, 600px)",
                boxSizing: "border-box",
              }}
              anchorEl={popupAnchor}
              positioning="beneath-left-minfill"
              clickCatchStyle={{ opacity: 0 }}
              onClose={closeDropDown}
              contentClassName="rounded p-0"
              persistInitialSize={true}
            >
              {searchList}
            </Popup>
          )}
        </>
      );
    }

    const [selectedFullOption] = selectedFullOptions;
    if (!label) {
      return select;
    }

    return (
      <div
        className={
          "Select w-fit " +
          (asRow ? " flex-row ai-center gap-p25 " : " flex-col gap-p25 ") +
          className
        }
        style={style}
      >
        {labelNode}
        {select}
        {showSelectedSublabel &&
          selectedFullOption &&
          !!selectedFullOption.subLabel?.length && (
            <FlexRow className="w-fit p-p5 text-1p5 gap-p5 font-14">
              {!!selectedFullOption.iconPath && (
                <Icon path={selectedFullOption.iconPath} size={1} />
              )}
              {selectedFullOption.subLabel}
            </FlexRow>
          )}
      </div>
    );
  }
}
