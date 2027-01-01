import type { SVGif } from "src/Testing";
import type { domToSVG } from "../domToSVG";
import { hasNamedAnimation } from "../utils/copyAnimationStylesToSvg";

type Capture = Awaited<ReturnType<typeof domToSVG>>;

export const removeObscuredLayers = ({
  light,
  dark,
  animations,
}: {
  light: Capture;
  dark: Capture;
  animations: SVGif.Animation[];
}) => {
  const targets = animations
    .flatMap((animation) =>
      "elementSelector" in animation ? [animation.elementSelector] : [],
    )
    .join(",");
  const lightCover = getFullscreenLayer(light, targets);
  const darkCover = getFullscreenLayer(dark, targets);
  /* The light export also renders in dark mode via CSS variables. */
  if (!lightCover || !darkCover || lightCover.element !== darkCover.element) {
    return;
  }

  for (const { obscured, svg, defs } of [lightCover, darkCover]) {
    obscured.forEach((layer) => layer.remove());
    /* Images are stored separately and can be shared by several layers. */
    const usedSymbols = new Set(
      Array.from(svg.querySelectorAll("use"), (use) => use.href.baseVal),
    );
    defs.querySelectorAll("symbol").forEach((symbol) => {
      if (!usedSymbols.has(`#${symbol.id}`)) {
        symbol.remove();
      }
    });
  }
};

const getFullscreenLayer = (
  { layers, svg, defs }: Capture,
  targets: string,
) => {
  const coverIndex = layers.findLastIndex((layer) =>
    coversViewport(layer, svg.viewBox.baseVal),
  );
  const cover = layers[coverIndex];
  if (!cover?._domElement || coverIndex === 0) {
    return;
  }
  const obscured = layers.slice(0, coverIndex);
  /* A scene can animate the cover itself or select a layer by its index. */
  if (
    targets &&
    (cover.firstElementChild?.closest(targets) ||
      obscured.some(
        (layer) => layer.matches(targets) || layer.querySelector(targets),
      ))
  ) {
    return;
  }
  return { element: cover._domElement, obscured, svg, defs };
};

const coversViewport = (
  layer: SVGGElement,
  { width, height }: DOMRectReadOnly,
) => {
  const rect = layer.firstElementChild;
  if (
    !layer._whatToRender?.background ||
    !(rect instanceof SVGRectElement) ||
    rect.rx.baseVal.value ||
    rect.ry.baseVal.value ||
    layer.style.opacity ||
    layer.style.maskImage ||
    layer.style.clipPath ||
    layer.style.filter ||
    layer.hasAttribute("transform") ||
    hasNamedAnimation(layer.style) ||
    hasNamedAnimation(rect.style)
  ) {
    return false;
  }

  const { fill, stroke, strokeWidth, strokeDasharray } = getComputedStyle(rect);
  if (!fill.startsWith("rgb(")) {
    return false;
  }
  /* rectangleToSVG insets the fill by half the border width. */
  const outset =
    stroke.startsWith("rgb(") && strokeDasharray === "none" ?
      parseFloat(strokeWidth) / 2
    : 0;
  const bounds = rect.getBBox();
  return (
    bounds.x <= outset &&
    bounds.y <= outset &&
    bounds.x + bounds.width + outset >= width &&
    bounds.y + bounds.height + outset >= height
  );
};
