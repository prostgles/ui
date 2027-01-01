import { includes } from "../../../dashboard/W_SQL/W_SQLBottomBar/W_SQLBottomBar";
import { SVG_NAMESPACE } from "../domToSVG";
import { isElementNode } from "../utils/isElementVisible";
import type { SVGContext } from "./elementToSVG";
import { BORDER_ELEMENT_SELECTOR } from "./rectangleToSVG";

export const addOverflowClipPath = (g: SVGGElement, context: SVGContext) => {
  const { _domElement: element, _whatToRender: whatToRender } = g;
  if (!element || !whatToRender) {
    return;
  }
  const { elemInfo, border } = whatToRender;
  const { x, y, width, height, style } = elemInfo;
  if (!mustAddClipPath(element, style)) {
    return;
  }

  /* Overflow clips the contents at the inner border, leaving the box and shadow outside the clip. */
  const content = Array.from(g.children).filter(
    (child) => !child.matches(BORDER_ELEMENT_SELECTOR),
  );
  if (!content.length) {
    return;
  }
  let clipGroup = g;
  if (content.length < g.childElementCount) {
    clipGroup = document.createElementNS(SVG_NAMESPACE, "g");
    clipGroup.append(...content);
    g.appendChild(clipGroup);
  }

  const borderWidth = border?.type === "border" ? border.borderWidth : 0;
  const inputBorderRadius =
    element instanceof HTMLInputElement ? "8px" : style.borderRadius || "0";
  const borderRadiusValue = Math.max(
    0,
    parseFloat(inputBorderRadius) - borderWidth,
  );
  const roundProperty =
    borderRadiusValue ? ` round ${borderRadiusValue}px` : "";
  const translate = g
    .getAttribute("transform")
    ?.split("translate(")[1]
    ?.split(")")[0];
  const [transformX = 0, transformY = 0] =
    translate ? translate.split(",").map((v) => parseFloat(v.trim())) : [0, 0];

  const top = y + borderWidth - transformY;
  const right = context.width - x - width + borderWidth - transformX;
  const bottom = context.height - y - height + borderWidth - transformY;
  const left = x + borderWidth - transformX;

  const insetValues = [top, right, bottom, left]
    .map((v) => (v < 0 ? 0 : v))
    .map((v) => `${v}px`)
    .join(" ");

  clipGroup._overflowClipPath = elemInfo;
  clipGroup.style.clipPath = `inset(${insetValues} ${roundProperty}) view-box`;
};

const mustAddClipPath = (element: HTMLElement, style: CSSStyleDeclaration) => {
  if (
    element instanceof HTMLSelectElement ||
    element instanceof HTMLButtonElement ||
    element instanceof HTMLLabelElement
  ) {
    return false;
  }
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return true;
  }

  if (element instanceof HTMLCanvasElement) {
    return true;
  }
  if (!includes(style.overflow, ["hidden", "auto", "scroll", "clip"])) {
    return false;
  }
  if (!element.children.length && element.childNodes.length) {
    return true;
  }

  /**
   * Ensures the sql tooltip is not overflowing out of the sql editor
  if (element.className.includes("monaco-scrollable-element")) {
    debugger;
  }
   */
  const isRelativeOrAbsolute = includes(style.position, [
    "relative",
    "absolute",
  ]);

  const isBoundingChildren = Array.from(element.children).some((child) => {
    if (!isElementNode(child)) {
      return false;
    }
    const childStyle = getComputedStyle(child);
    if (childStyle.position === "absolute") return isRelativeOrAbsolute;
    if (childStyle.position !== "fixed") return true;
  });
  return isBoundingChildren;
  /* To expensive and not accurate enough */
  // return Array.from(element.children).some(
  //   (child) => isElementVisible(child).isVisible,
  // );
};
