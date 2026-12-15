import { usePromise } from "prostgles-client";
import React, { useEffect, useState } from "react";
import sanitizeHtml from "sanitize-html";
import { classOverride, type DivProps } from "./Flex";

export const cachedSvgs = new Map<string, string>();
const pendingSvgs = new Map<string, Promise<string>>();

export const fetchNamedSVG = async (iconName: string) => {
  const iconNameContainsOnlyLettersAndMaybeEndWithDigits =
    /^[a-zA-Z]+(\d+)?$/.test(iconName);
  if (!iconNameContainsOnlyLettersAndMaybeEndWithDigits) {
    console.error(
      `Icon name "${iconName}" iconNameContainsOnlyLettersAndMaybeEndWithDigits`,
    );
    return;
  }
  return getIcon(iconName);
};

const getIconPath = (icon: string) => `/icons/${icon}.svg`;

export const SvgIcon = ({
  icon,
  className,
  size,
  style,
  fallbackIcon = "CrosshairsQuestion",
}: {
  icon: string;
  fallbackIcon?: string;
  className?: string;
  style?: React.CSSProperties;
  size?: number | "button";
}) => {
  const iconPath = getIconPath(icon);
  const fallbackIconPath = fallbackIcon ? getIconPath(fallbackIcon) : undefined;
  const [svg, setSvg] = useState(
    cachedSvgs.get(iconPath) ||
      (fallbackIconPath && cachedSvgs.get(fallbackIconPath)),
  );
  useEffect(() => {
    let cancelled = false;
    void getIcon(icon, fallbackIcon).then((fetchedSvg) => {
      if (!cancelled) {
        setSvg(fetchedSvg);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [icon, fallbackIcon]);

  const sizePx = `${size === "button" ? 16 : size || 24}px`;
  return (
    <div
      className={classOverride("f-0", className)}
      style={{
        width: sizePx,
        height: sizePx,
        ...style,
      }}
      dangerouslySetInnerHTML={!svg ? undefined : { __html: svg }}
    />
  );
};

export const getIcon = async (
  icon: string,
  fallbackIcon?: string,
): Promise<string> => {
  const iconPath = getIconPath(icon);
  const cached = cachedSvgs.get(iconPath);
  if (cached !== undefined) {
    return cached;
  }

  let request = pendingSvgs.get(iconPath);
  if (!request) {
    request = fetchIconAndCache(iconPath);
    pendingSvgs.set(iconPath, request);
  }

  try {
    return await request;
  } catch (error) {
    if (fallbackIcon) {
      return getIcon(fallbackIcon);
    }
    console.error(`Error fetching SVG icon at ${iconPath}:`, error);
    return "";
  }
};

const fetchIconAndCache = async (iconPath: string) => {
  try {
    const res = await fetch(iconPath);
    if (!res.ok) {
      throw new Error(`${res.status} ${res.statusText}`);
    }

    const svgRaw = await res.text();
    const svg = sanitizeHtml(svgRaw, {
      allowedTags: ["svg", "path"],
      allowedAttributes: {
        svg: ["width", "height", "view", "style", "xmlns", "viewBox", "role"],
        path: ["d", "style"],
      },
      parser: {
        lowerCaseTags: false,
        lowerCaseAttributeNames: false,
      },
    });

    cachedSvgs.set(iconPath, svg);
    return svg;
  } finally {
    pendingSvgs.delete(iconPath);
  }
};

type SvgIconFromURLProps = DivProps & {
  url: string;
  /**
   * @default "mask"
   * mask = uses currentColor
   * background = maintains original colours
   */
  mode?: "background" | "mask" | "auto";
};
export const SvgIconFromURL = ({
  url,
  className,
  style,
  mode: propsMode = "auto",
  ...divProps
}: SvgIconFromURLProps) => {
  const modeOverride = usePromise(async () => {
    if (propsMode !== "auto") return;
    return getSvgIconMode(url);
  }, [propsMode, url]);
  const mode = propsMode === "auto" ? modeOverride : propsMode;
  const [resolvedUrl, setResolvedUrl] = useState(url);

  useEffect(() => {
    let cancelled = false;
    void getImageUrl(url).then((imageUrl) => {
      if (!cancelled) setResolvedUrl(imageUrl);
    });

    return () => {
      cancelled = true;
    };
  }, [url]);

  return (
    <div
      {...divProps}
      className={classOverride("SvgIconFromURL", className)}
      style={{
        ...style,
        ...(mode === "mask" ?
          {
            backgroundColor: "currentColor",
            maskImage: `url(${JSON.stringify(resolvedUrl)}) `,
            maskSize: "cover",
          }
        : {
            backgroundImage: `url(${JSON.stringify(resolvedUrl)}) `,
            backgroundSize: "cover",
          }),
      }}
    />
  );
};

const FALLBACK_ICON_URL = "/icons/Help.svg";
const cachedSvgIconModes = new Map<string, Promise<"mask" | "background">>();
const cachedImageUrls = new Map<string, Promise<string>>();

const getSvgIconMode = (url: string) => {
  const cachedMode = cachedSvgIconModes.get(url);
  if (cachedMode) return cachedMode;

  const modePromise = fetch(url)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      const contentType = response.headers.get("content-type");
      if (contentType?.includes("image/svg+xml")) {
        const svg = await response.text();
        if (svg.includes("currentColor")) return "mask" as const;
      }
      return "background" as const;
    })
    .catch((error: unknown) => {
      cachedSvgIconModes.delete(url);
      throw error;
    });
  cachedSvgIconModes.set(url, modePromise);
  return modePromise;
};

const getImageUrl = (url: string) => {
  const cachedImageUrl = cachedImageUrls.get(url);
  if (cachedImageUrl) return cachedImageUrl;

  const imageUrlPromise = new Promise<string>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(url);
    image.onerror = () => {
      cachedImageUrls.delete(url);
      resolve(FALLBACK_ICON_URL);
    };
    image.src = url;
  });
  cachedImageUrls.set(url, imageUrlPromise);
  return imageUrlPromise;
};
