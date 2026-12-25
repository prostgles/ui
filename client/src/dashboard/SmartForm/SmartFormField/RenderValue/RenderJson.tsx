import React from "react";

export const RenderJson = ({
  value,
  maxLength = 1000,
}: {
  value: unknown;
  maxLength: number | undefined;
}) => {
  const parts: { text: string; style: React.CSSProperties }[] = [];
  let remaining = Math.max(
    0,
    Math.min(Number.isFinite(maxLength) ? maxLength : 1000, 10_000),
  );
  let visited = 0;
  const budget = { truncated: false };
  const text = (
    value: string,
    style: React.CSSProperties = styles.punctuation,
  ) => {
    const clipped = value.slice(0, remaining);
    if (clipped) parts.push({ text: clipped, style });
    remaining -= clipped.length;
    if (clipped.length < value.length) budget.truncated = true;
  };
  const quoted = (value: string, style: React.CSSProperties) => {
    text('"', style);
    text(value, style);
    text('"', style);
  };
  const render = (current: unknown, depth: number) => {
    if (!remaining || visited >= 500 || depth >= 32) {
      budget.truncated = true;
      return;
    }
    visited++;
    if (current === null) return text("null", styles.punctuation);
    if (typeof current === "string") return quoted(current, styles.string);
    if (typeof current === "number")
      return text(String(current), styles.number);
    if (typeof current === "boolean")
      return text(String(current), styles.boolean);
    if (typeof current !== "object")
      return text(typeof current === "bigint" ? current.toString() : "null");

    const isArray = Array.isArray(current);
    text(isArray ? "[" : "{");
    let first = true;
    const renderEntry = (entry: unknown, key: string | undefined) => {
      if (!first) text(", ");
      first = false;
      if (key !== undefined) {
        quoted(key, styles.key);
        text(": ");
      }
      render(entry, depth + 1);
    };
    if (isArray) {
      for (const entry of current) {
        if (!remaining || budget.truncated) {
          budget.truncated = true;
          break;
        }
        renderEntry(entry, undefined);
      }
    } else {
      for (const key in current) {
        if (!Object.prototype.hasOwnProperty.call(current, key)) continue;
        if (!remaining || budget.truncated) {
          budget.truncated = true;
          break;
        }
        renderEntry((current as Record<string, unknown>)[key], key);
      }
    }
    if (!budget.truncated) text(isArray ? "]" : "}");
  };
  render(value, 0);
  if (budget.truncated) {
    const last = parts.at(-1);
    if (remaining) text("…");
    else if (last) last.text = last.text.slice(0, -1) + "…";
  }
  return (
    <span
      data-json-truncated={budget.truncated || undefined}
      title={parts.map((part) => part.text).join("")}
    >
      {parts.map((part, index) => (
        <span key={index} style={part.style}>
          {part.text}
        </span>
      ))}
    </span>
  );
};

const styles = {
  key: { color: "var(--color-json)" },
  string: { color: "var(--color-text)" },
  number: { color: "var(--color-number)" },
  boolean: { color: "var(--color-boolean)" },
  punctuation: { color: "var(--text-2)" },
};
