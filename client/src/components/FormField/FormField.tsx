import React from "react";
import "./FormField.css";

import { mdiClose, mdiFullscreen } from "@mdi/js";
import type { ValidatedColumnInfo } from "prostgles-types";
import { includes, isDefined } from "prostgles-types";
import { scrollIntoViewIfNeeded } from "src/utils/utils";
import { ChipArrayEditor } from "../../dashboard/SmartForm/ChipArrayEditor";
import {
  getInputAutocomplete,
  getInputType,
} from "../../dashboard/SmartForm/SmartFormField/fieldUtils";
import { RenderValue } from "../../dashboard/SmartForm/SmartFormField/RenderValue";
import type { AsJSON } from "../../dashboard/SmartForm/SmartFormField/useSmartFormFieldAsJSON";
import type { TestSelectors } from "../../Testing";
import Btn from "../Btn";
import { Checkbox } from "../Checkbox";
import { generateUniqueID } from "../FileInput/FileInput";
import { classOverride, FlexRow } from "../Flex";
import { Label } from "../Label";
import List from "../List";
import Popup, { DATA_HAS_VALUE, DATA_NULLABLE } from "../Popup/Popup";
import { Select, type FullOption } from "../Select/Select";
import {
  FormFieldSkeleton,
  type FormFieldCommonProps,
} from "./FormFieldSkeleton";
import { onFormFieldKeyDown } from "./onFormFieldKeyDown";

export type FormFieldTypes =
  | "text"
  | "number"
  | "password"
  | "email"
  | "file"
  | "checkbox"
  | "integer"
  | "username"
  | "url"
  | "date"
  | "time"
  | "color";
type FormFieldNullOpt<Nullable = false, Optional = false> =
  Nullable extends true ? null
  : Optional extends true ? undefined
  : never;
type FormFieldValueType<
  T extends FormFieldTypes,
  Nullable = false,
  Optional = false,
> =
  | FormFieldNullOpt<Nullable, Optional>
  | (T extends "number" | "integer" ? number
    : T extends "text" | "password" | "email" | "url" | "username" ? string
    : T extends "file" ? FileList
    : T extends "checkbox" ? boolean
    : any);

export type FormFieldProps<
  T extends FormFieldTypes,
  Nullable extends boolean = false,
  Optional extends boolean = false,
> = TestSelectors &
  FormFieldCommonProps & {
    onChange?: (
      val: FormFieldValueType<T, Nullable, Optional>,
      // val: string | boolean | FileList | null | undefined,
      e?: any,
    ) => void;
    onInput?: (e: React.FormEvent<HTMLInputElement>) => void;
    type?: T;
    /** Single-line input height: small = 32px (default), default = 40px. */
    size?: "small" | "default";
    id?: string;
    readOnly?: boolean;
    /**
     * Passed to the input
     */
    required?: boolean;
    /**
     * If true and value is not null will allow setting value to null
     */
    nullable?: Nullable;
    /**
     * If true and value is not undefined will allow setting value to undefined
     */
    optional?: Optional;
    value?: FormFieldValueType<T, Nullable, Optional>;
    rawValue?: any;
    defaultValue?: string | number;
    options?: readonly (string | number | null)[];
    fullOptions?: readonly FullOption[];
    autoComplete?: string;
    accept?: string;
    asTextArea?: boolean;
    inputContent?: React.ReactNode;

    placeholder?: string;
    autoResize?: boolean;
    inputClassName?: string;
    wrapperStyle?: React.CSSProperties;
    inputStyle?: React.CSSProperties;
    hintWrapperStyle?: React.CSSProperties;
    multiSelect?: boolean;
    labelAsValue?: boolean;
    onSuggest?: (term?: string) => Promise<string[]>;
    name?: string;
    inputProps?: Omit<
      React.DetailedHTMLProps<
        React.InputHTMLAttributes<HTMLInputElement>,
        HTMLInputElement
      >,
      "children" | "onChange" | "value" | "defaultValue"
    >;
    hideClearButton?: boolean;

    asJSON?: AsJSON["component"];
    arrayType?: Pick<ValidatedColumnInfo, "udt_name" | "tsDataType">;
    leftIcon?: React.ReactNode;
    labelRightContent?: React.ReactNode;
    showFullScreenToggle?: boolean;

    variant?: "row";
  };

type FormFieldState = {
  activeSuggestionIdx?: number;
  suggestions?: string[];
  options?: string[];
  numLockAlert?: boolean;
  fullScreen?: boolean;
};
export default class FormField<
  T extends FormFieldTypes,
  Nullable extends boolean = false,
  Optional extends boolean = false,
> extends React.Component<
  FormFieldProps<T, Nullable, Optional>,
  FormFieldState
> {
  state: FormFieldState = {};

  rootDiv?: HTMLDivElement;
  refWrapper?: HTMLDivElement;

  textArea: HTMLTextAreaElement | null = null;
  setResizer = () => {
    const { asTextArea, autoResize = true } = this.props;
    if (this.rootDiv && asTextArea && autoResize && !this.textArea) {
      const textArea = this.rootDiv.querySelector("textarea");
      if (textArea) {
        this.textArea = textArea;
        textArea.addEventListener("input", this.resize, false);
        setTimeout(() => {
          this.resize();
        }, 10);
      }
    }
  };

  /** Must autoresize only if it's an increase */
  resize = () => {
    if (this.textArea) {
      const ta = this.textArea;
      const newH = Math.min(100, ta.scrollHeight);
      const newW = ta.scrollWidth; // + 34
      let w = ta.offsetWidth; // Number(ta.style.width.slice(0, -2));
      w = Number.isFinite(w) && w >= ta.offsetWidth ? w : ta.offsetWidth;
      let h = ta.offsetHeight; // Number(ta.style.height.slice(0, -2));
      h = Number.isFinite(h) && h >= ta.offsetWidth ? h : ta.offsetHeight;

      if (w < newW) {
        ta.style.width = "";
        ta.style.width = newW + "px";
      }
      if (h < newH) {
        ta.style.height = "";
        ta.style.height = newH + "px";
      }
    }
  };

  mounted = false;
  componentDidMount() {
    this.mounted = true;
    this.setResizer();
  }

  componentWillUnmount() {
    this.mounted = false;
    if (this.textArea)
      this.textArea.removeEventListener("input", this.resize, false);
  }
  componentDidUpdate(prevProps: FormFieldProps<T, Nullable, Optional>) {
    const err = this.props.error,
      preverr = prevProps.error;
    if (this.rootDiv && (err || preverr) && err !== preverr) {
      scrollIntoViewIfNeeded(this.rootDiv, {
        block: "end",
        behavior: "smooth",
      });
    }
    this.setResizer();
    if (prevProps.value !== this.props.value) {
      this.resize();

      if (
        this.inputRef &&
        /text|password|search|tel|url/.test(this.inputRef.type) &&
        this.cursorPosition !== undefined &&
        (this.inputRef.selectionStart !== this.cursorPosition ||
          this.inputRef.selectionEnd !== this.cursorPosition)
      ) {
        this.inputRef.selectionStart = this.cursorPosition;
        this.inputRef.selectionEnd = this.cursorPosition;
      }
    }
  }

  focus = (e) => {};

  blur = (e) => {};

  changing?: {
    value: any;
    timeout: any;
  };

  onChange = (
    input: HTMLInputElement,
    event:
      React.ChangeEvent<HTMLInputElement> | React.KeyboardEvent<HTMLDivElement>,
  ) => {
    const { onChange, onSuggest } = this.props;

    if (!onChange) return;

    const value =
      input.type === "file" ? input.files
      : input.type === "checkbox" ? input.checked
      : input.value;
    onChange(value as FormFieldValueType<T, Nullable, Optional>, event);

    if (!onSuggest) return;
    if (this.changing) clearTimeout(this.changing.timeout);
    const delay = this.changing ? 100 : 0;
    this.changing = {
      value,
      timeout: setTimeout(async () => {
        if (this.mounted && this.changing) {
          const { onSuggest } = this.props;
          const { value } = this.changing;
          if (onSuggest) {
            const suggestions = await onSuggest(this.changing.value);
            this.setState({
              suggestions:
                suggestions.length === 1 && suggestions[0] === value ?
                  undefined
                : suggestions,
            });
          }
          this.changing = undefined;
        }
      }, delay),
    };
  };

  cursorPosition?: number = 0;
  inputRef?: HTMLInputElement;
  inputSelStart?: number;
  id?: string;
  render(): React.ReactNode {
    const {
      onChange,
      label,
      value,
      defaultValue,
      required = false,
      type = "text", // https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input
      autoComplete = "on", // https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/autocomplete
      error,
      hint,
      placeholder,
      className = "",
      inputClassName = "",
      style = {},
      inputStyle = {},
      size = "small",
      asTextArea = false,
      accept,
      onInput,
      rightIcons = null,
      rightContent = null,
      title,
      nullable = false,
      optional = false,
      multiSelect,
      labelAsValue,
      options = this.state.options,
      fullOptions,
      name = this.props.type,
      inputProps: _inputProps = {},
      hideClearButton = false,
      maxWidth = "400px",
      rawValue: rval,
      labelStyle = {},
      disabledInfo,
      arrayType,
      rightContentAlwaysShow,
      asJSON,
      variant,
      showFullScreenToggle,
      leftIcon,
      hintWrapperStyle,
    } = this.props;

    this.id ??= this.props.id ?? generateUniqueID();
    const id = this.id;

    const arrayEditor =
      arrayType ?
        <ChipArrayEditor
          size={size}
          elemTsType={arrayType.tsDataType}
          elemUdtName={arrayType.udt_name}
          inputType={getInputType({
            name: name ?? "text",
            ...arrayType,
          }).toLowerCase()}
          values={(value || []) as string[]}
          onChange={onChange as any}
        />
      : null;

    const readOnly = this.props.readOnly ?? false;

    const { suggestions, activeSuggestionIdx = 0, numLockAlert } = this.state;
    const rawValue = [rval, defaultValue, value].find((v) => v !== undefined);

    let wrapperStyle: React.CSSProperties =
      options ?
        {
          width: "fit-content",
          minWidth: 0,
        }
      : {};

    const disablePressStyle: React.CSSProperties = {
      pointerEvents: "none",
      touchAction: "none",
    };

    if (type === "checkbox" && readOnly) {
      wrapperStyle = {
        ...wrapperStyle,
        backgroundColor: "var(--bg-color-2)",
        ...disablePressStyle,
      };
    }

    let valProp: {
      value?: any;
      defaultValue?: any;
      checked?: boolean;
    } = {
      value: includes([undefined, null], value) ? "" : value,
    };

    if (readOnly) valProp = { value };
    if (defaultValue) valProp = { defaultValue };

    let inputClass =
      (size === "small" && !asTextArea ? " font-medium " : " font-semibold ") +
      "formfield-bg-color ";
    if (type !== "checkbox") {
      wrapperStyle = {
        ...wrapperStyle,
      };
    }

    if (type.startsWith("file")) {
      inputClass += " pointer ";
    }

    let extraInptStyle = {};
    if (type === "color" && value) {
      wrapperStyle = {
        ...wrapperStyle,
        backgroundColor: (value as string) || "white",
        cursor: "pointer",
      };
      extraInptStyle = { opacity: 0 };
    }
    if (type === "checkbox") {
      valProp = {
        checked: Boolean(value || defaultValue),
      };
      wrapperStyle = {
        ...wrapperStyle,
        minWidth: 0,
        width: "fit-content",
        border: "none",
        overflow: "visible",
      };
    }
    if (asTextArea || arrayEditor) {
      wrapperStyle = { ...wrapperStyle, border: "none", overflow: "visible" };
    }

    inputClass += " " + inputClassName;

    const onDragStop = (e: React.DragEvent<HTMLInputElement>) => {
      e.currentTarget.classList.toggle("active-drop-target", false);
    };

    const ref = (e: HTMLInputElement | null) => {
      if (e) {
        this.inputRef = e;
        //@ts-ignore
        e.forceDemoValue = (val: any) => {
          this.props.onChange?.(val);
        };
      }
    };

    const inputProps: React.DetailedHTMLProps<
      React.InputHTMLAttributes<HTMLInputElement>,
      HTMLInputElement
    > = {
      id,
      key: id,
      required,
      readOnly,
      className: inputClass,
      type,
      accept,
      ...valProp,
      // ...(type !== "file" ? valProp : undefined),
      autoComplete,
      onInput,
      placeholder,
      name,
      /** Why doesn't this happen by default ?! */
      ...{ autoCorrect: "off", autoCapitalize: "off" },
      ..._inputProps,
      style: { ...extraInptStyle, ...inputStyle, ..._inputProps.style },
      onChange: (event) => {
        const { currentTarget } = event;
        this.cursorPosition = currentTarget.selectionStart!;
        return this.onChange(currentTarget, event);
      },
      onKeyDown:
        type === "number" ?
          (e) => {
            const numLockAlert =
              !e.getModifierState("NumLock") &&
              e.nativeEvent.code.startsWith("Numpad") &&
              e.key !== e.nativeEvent.code.slice(0, "Numpad".length); //(NUMLOCK_KEYS.includes(e.key) || !e.currentTarget.value && ["ArrowRight", "ArrowLeft"].includes(e.key) )
            if (numLockAlert !== this.state.numLockAlert) {
              this.setState({ numLockAlert });
            }
            _inputProps.onKeyDown?.(e);
            const node = e.target as HTMLInputElement;
            if (!node.placeholder && !/^-?\d+$/.test(value as string)) {
              node.placeholder = "Numbers only";
            }
          }
        : undefined,
      onFocus:
        !_inputProps.onFocus ? undefined : (
          (e) => {
            _inputProps.onFocus?.(e);
          }
        ),
      // ...(!type.startsWith("file") ?
      //   {}
      // :
      ...{
        onDragOver: (e) => {
          e.currentTarget.classList.toggle("active-drop-target", true);
        },
        onDrop: onDragStop,
        onDragEnd: onDragStop,
        onDragExit: onDragStop,
        onDragLeave: onDragStop,
      },
    };

    const selectSuggestion = (key) => {
      onChange?.(key);
      this.setState({ suggestions: undefined });
    };

    const textareaStyle: React.CSSProperties = {
      width: "100%",
      minWidth: "5em",
      minHeight: "2em",
      whiteSpace: "pre-line",
      borderRadius: ".5em",
      resize: "vertical",
      ...inputProps.style,
    };

    const singleLineStyle: React.CSSProperties =
      size === "small" ?
        {
          ...smallFormFieldTextStyle,
          minHeight: "calc(var(--small-control-size) - 2px)",
        }
      : { fontSize: "16px", minHeight: "38px" };
    const inputFinalStyle = {
      ...(inputProps.type !== "file" ?
        {
          padding: ".4em .5em 4px .5em",
        }
      : {
          paddingBottom: "4px",
        }),
      ...singleLineStyle,
      ...inputProps.style,
      ...(rval === null && { fontStyle: "italic" }),
    };

    const inputContent = arrayEditor || this.props.inputContent;

    const inputNode =
      inputContent ? inputContent
        // : type === "file" ? <InputFile {...(inputProps as any)} />
      : type === "checkbox" ? <Checkbox {...inputProps} />
      : readOnly ?
        <div
          className="pr-p5 font-16 ta-left o-auto"
          style={{ fontWeight: 500, maxHeight: "30vh" }}
        >
          <RenderValue column={undefined} value={rawValue} />
        </div>
      : asTextArea ?
        <textarea
          ref={ref}
          {...(inputProps as any)}
          className={classOverride(inputProps.className ?? "", " text-0")}
          style={textareaStyle}
        />
      : <input
          ref={ref}
          {...inputProps}
          {...(rval === null && { placeholder: "NULL" })}
          style={inputFinalStyle}
        />;

    let clearButton: React.ReactNode = null;
    if (
      !readOnly &&
      !disabledInfo &&
      onChange &&
      (nullable || optional) &&
      !hideClearButton
    ) {
      if (nullable && optional) {
        clearButton = (
          <Select
            btnProps={{
              iconPath: mdiClose,
              children: "",
              style: { background: "transparent" },
            }}
            options={[
              rawValue !== null ? "NULL" : undefined,
              rawValue !== undefined ? "undefined" : undefined,
            ].filter(isDefined)}
            onChange={(v) => {
              onChange(
                (v === "NULL" ? null : undefined) as FormFieldValueType<
                  T,
                  Nullable,
                  Optional
                >,
              );
            }}
          />
        );
      } else if (
        (rawValue !== undefined && optional) ||
        (rawValue !== null && nullable)
      ) {
        clearButton = (
          <Btn
            data-command="FormField.clear"
            title={`Set to ${optional ? "undefined" : "null"}`}
            style={{
              /** To ensure it's centered with the rest of the content */
              height: "100%",
              ...(type === "checkbox" ? { padding: "0" } : {}), // paddingLeft: 0
            }}
            iconPath={mdiClose}
            onClick={(e) => {
              onChange(
                (optional ? undefined : null) as FormFieldValueType<
                  T,
                  Nullable,
                  Optional
                >,
                e,
              );
            }}
            // size="small"
            className="rounded-r"
          />
        );
      }
    }

    const isEditableSelect = !readOnly && Array.isArray(options ?? fullOptions);

    if (this.state.fullScreen && showFullScreenToggle) {
      return (
        <Popup
          title={
            typeof label === "string" ? label : (
              <Label variant="normal" {...label} />
            )
          }
          headerRightContent={this.props.labelRightContent}
          positioning="fullscreen"
          onClose={() => {
            this.setState({ fullScreen: false });
          }}
        >
          {inputNode}
        </Popup>
      );
    }

    return (
      <FormFieldSkeleton
        id={id}
        title={title}
        ref={(e) => {
          if (e) this.rootDiv = e;
        }}
        leftIcon={leftIcon}
        data-command={isEditableSelect ? undefined : this.props["data-command"]}
        data-key={this.props["data-key"]}
        className={`${className} ${nullable ? DATA_NULLABLE : ""} ${value !== undefined && value !== null && value !== "" ? DATA_HAS_VALUE : ""}`}
        disabledInfo={disabledInfo}
        style={style}
        onBlur={() => {
          if (suggestions) {
            this.setState({ suggestions: undefined });
          }
        }}
        //@ts-ignore
        onKeyDown={(e) => onFormFieldKeyDown.bind(this)(e, selectSuggestion)}
        hintWrapperStyle={{
          flex: 1,
          ...hintWrapperStyle,
          ...(variant === "row" && { flexDirection: "row" }),
          ...(asJSON && { minWidth: "min(400px, 90vw)" }),
        }}
        label={label}
        labelStyle={{
          ...(size === "small" &&
            !asTextArea && { fontSize: "14px", fontWeight: 400 }),
          ...labelStyle,
        }}
        labelRightContent={
          (this.props.labelRightContent || showFullScreenToggle) && (
            <FlexRow className="gap-p5">
              {this.props.labelRightContent}
              {showFullScreenToggle && (
                <Btn
                  title="Click to toggle full screen"
                  className="show-on-trigger-hover"
                  iconPath={mdiFullscreen}
                  size="micro"
                  style={{ padding: "0" }}
                  onClick={() => {
                    this.setState({ fullScreen: !this.state.fullScreen });
                  }}
                />
              )}
            </FlexRow>
          )
        }
        errorWrapperClassname={`${type !== "checkbox" ? "flex-col" : "flex-row"} gap-p5 min-w-0 ${isEditableSelect || (inputContent && asJSON !== "codeEditor" && type !== "checkbox") ? "" : "f-1"}`}
        inputWrapperClassname={
          (type === "checkbox" ? " ai-center " : "") +
          (inputContent && !isEditableSelect && asJSON !== "codeEditor" ?
            " input-wrapper-unset focus-border-unset "
          : type === "checkbox" || asJSON === "JSONBSchema" || arrayEditor ?
            " focus-border-unset "
          : " ") +
          ((
            options ||
            fullOptions ||
            asJSON === "JSONBSchema" ||
            type === "checkbox"
          ) ?
            "w-fit"
          : "w-full")
        }
        inputWrapperStyle={{
          ...wrapperStyle,
          maxWidth: asTextArea ? "100%" : maxWidth,
          ...(asJSON === "codeEditor" && { minHeight: "40px" }),
          ...(((readOnly && asJSON !== "codeEditor") ||
            asJSON === "JSONBSchema") && {
            border: "unset",
            boxShadow: "unset",
            borderRadius: "unset",
            /**
             * To ensure focus-border on select controls is visible
             */
            overflow: asJSON === "JSONBSchema" ? "visible" : undefined,
          }),
          ...this.props.wrapperStyle,
        }}
        rightIconsShowBorder={Boolean(
          type !== "checkbox" && !asTextArea && !inputContent,
        )}
        error={error}
        warning={numLockAlert ? "NumLock is off" : undefined}
        rightIcons={Boolean(rightIcons) && <>{rightIcons}</>}
        hint={hint}
        rightContent={
          Boolean(rightContent || clearButton) && (
            <>
              {clearButton}
              {rightContent}
            </>
          )
        }
        rightContentAlwaysShow={rightContentAlwaysShow}
      >
        {isEditableSelect ?
          <Select
            className="FormField_Select noselect f-1"
            style={{
              ...singleLineStyle,
              paddingLeft: "6px",
            }}
            data-command={this.props["data-command"]}
            variant="div"
            fullOptions={options?.map((key) => ({ key })) ?? fullOptions ?? []}
            onChange={
              !onChange ? undefined : (
                (val) => {
                  //@ts-ignore
                  onChange(val);
                }
              )
            }
            asRow={variant === "row"}
            value={rawValue}
            multiSelect={multiSelect}
            labelAsValue={labelAsValue}
            btnProps={{
              id,
              variant: "select",
            }}
          />
        : inputNode}
        {!this.props.onSuggest || !suggestions ? null : (
          <List
            anchorRef={this.refWrapper}
            selectedValue={suggestions[activeSuggestionIdx]}
            items={suggestions.map((key) => ({
              key,
              node:
                (key as any) === null ? <i>NULL</i>
                : key.trim() === "" ? <i>Empty</i>
                : null,
              onPress: (e) => {
                selectSuggestion(key);
              },
            }))}
            onClose={() => {
              this.setState({ suggestions: undefined });
            }}
          />
        )}
      </FormFieldSkeleton>
    );
  }
}

export const smallFormFieldTextStyle = {
  fontSize: "14px",
  fontWeight: 600,
} satisfies React.CSSProperties;
