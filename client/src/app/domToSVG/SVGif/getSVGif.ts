import { fixIndent } from "@common/utils";
import type { SVGif } from "src/Testing";
import { SVG_NAMESPACE } from "../domToSVG";
import { addSVGifPointer } from "./addSVGifPointer";
import { addSVGifTimelineControls } from "./addSVGifTimelineControls";
import { getSVGifAnimations } from "./getSVGifAnimations";
import { getSVGifParsedScenes } from "./getSVGifParsedScenes";
import { compressSVGif } from "./compressSVGif";

export const getSVGif = (
  scenes: SVGif.Scene[],
  svgFiles: Map<string, string>,
) => {
  const { parsedScenes, firstScene } = getSVGifParsedScenes(scenes, svgFiles);
  const { viewBox, width, height } = firstScene;
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("xmlns", SVG_NAMESPACE);
  svg.setAttribute("viewBox", viewBox);
  const style = document.createElementNS(SVG_NAMESPACE, "style");
  svg.appendChild(style);
  const appendStyle = (s: string) => {
    style.textContent += "\n\n" + fixIndent(s);
  };
  const g = document.createElementNS(SVG_NAMESPACE, "g");
  g.setAttribute("id", "all-scenes");
  svg.appendChild(g);

  const { cursorKeyframes, sceneAnimations, totalDuration } =
    getSVGifAnimations({ width, height }, g, parsedScenes, appendStyle);

  const getThisAnimationProperty = (
    args: Omit<
      Parameters<typeof getAnimationProperty>[0],
      "totalDuration" | "loop"
    >,
    onlyValue?: boolean,
  ) => getAnimationProperty({ ...args, totalDuration }, onlyValue);

  sceneAnimations.forEach(({ sceneId, keyframes }) => {
    const animationName = `scene-${sceneId}-anim`;
    appendStyle(`
      @keyframes ${animationName} {
      ${keyframes.map((v) => `  ${v}`).join("\n")}
      }
      ${getThisAnimationProperty({ elemSelector: `#${sceneId}`, animName: animationName })}
    `);
  });

  addSVGifTimelineControls({
    width,
    height,
    appendStyle,
    g,
    totalDuration,
    sceneAnimations,
  });
  addSVGifPointer({
    cursorKeyframes,
    g,
    appendStyle,
    totalDuration,
    isDarkTheme: scenes.some((s) => s.svgFileName.includes(".dark")),
  });

  const defs = compressSVGif(svg, parsedScenes, appendStyle);
  addBackdropBlurs(svg, defs, appendStyle);

  svg
    .querySelectorAll("[data-selector]")
    .forEach((el) => el.removeAttribute("data-selector"));
  // document.body.appendChild(svg); // debugging

  /** Remove defs with empty styles */
  svg.querySelectorAll("defs").forEach((defs) => {
    if (!defs.innerHTML || !defs.innerHTML.trim()) {
      defs.remove();
    }
  });
  svg.setAttribute("data-duration", totalDuration);
  const xmlSerializer = new XMLSerializer();
  const svgString = xmlSerializer.serializeToString(svg);
  return svgString;
};

/* WebKit ignores CSS blur on groups in embedded SVGs. Share native filters across scenes. */
const addBackdropBlurs = (
  svg: SVGSVGElement,
  defs: SVGDefsElement,
  appendStyle: (style: string) => void,
) => {
  const getBlurFilter = (radius: number) => {
    const id = `backdrop-blur-${radius}`;
    if (!defs.querySelector(`[id="${id}"]`)) {
      const filter = document.createElementNS(SVG_NAMESPACE, "filter");
      filter.id = id;
      filter.setAttribute("color-interpolation-filters", "sRGB");
      const blur = document.createElementNS(SVG_NAMESPACE, "feGaussianBlur");
      blur.setAttribute("stdDeviation", String(radius));
      filter.appendChild(blur);
      defs.appendChild(filter);
    }
    return `url(#${id})`;
  };

  const radii = new Set<number>();
  svg.querySelectorAll("g").forEach((group) => {
    const radius = Number(/^blur\(([\d.]+)px\)$/.exec(group.style.filter)?.[1]);
    if (!radius) {
      return;
    }
    radii.add(radius);
    group.style.removeProperty("filter");
    group.setAttribute("filter", getBlurFilter(radius));
  });

  /* Chromium can drop subpixel blurs. Keep at least one pixel at a 320px embed width. */
  const { width } = svg.viewBox.baseVal;
  const narrowRadius = width / 320;
  radii.forEach((radius) => {
    if (radius < narrowRadius) {
      appendStyle(`
        @media (width < ${width / radius}px) {
          [filter="${getBlurFilter(radius)}"] { filter: ${getBlurFilter(narrowRadius)}; }
        }
      `);
    }
  });
};

export const getAnimationProperty = (
  {
    elemSelector,
    animName,
    totalDuration,
    otherProps = "",
    easeFunction = "ease-in-out",
  }: {
    elemSelector: string;
    animName: string;
    totalDuration: number;
    otherProps?: string;
    easeFunction?: "ease-in-out" | "ease-out";
  },
  onlyValue = false,
) => {
  const loop = true as boolean;
  const value = `animation: ${animName} ${totalDuration}ms ${easeFunction} ${
    loop ? "infinite" : "forwards"
  };`;
  if (onlyValue) return value;
  return fixIndent(`
      ${elemSelector} {
        ${value}
        ${otherProps}
      }
    `);
};
