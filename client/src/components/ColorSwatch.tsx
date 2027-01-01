import React from "react";

export const ColorSwatch = ({ color }: { color: string }) => (
  <span
    role="img"
    aria-label={color}
    title={color}
    className="round b b-color f-0"
    style={{
      display: "inline-block",
      width: "1.25em",
      height: "1.25em",
      backgroundColor: color,
    }}
  />
);
