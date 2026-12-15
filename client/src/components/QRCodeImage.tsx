import React, { useEffect, useRef } from "react";
import PopupMenu from "./PopupMenu";

type QRCodeImageProps = {
  url: string | undefined;
  size?: number;
  variant: "href-wrapped" | "table-cell" | "canvas-only";
};

export const QRCodeImage = ({ size, url, variant }: QRCodeImageProps) => {
  const canvasNode = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasNode.current;
    if (!canvas || !url) {
      return;
    }
    let cancelled = false;
    void import("qrcode")
      .then(({ default: QRCode }) => {
        if (cancelled) {
          return;
        }
        const width =
          Number.isFinite(size) ? size : (
            Math.min(canvas.offsetWidth, canvas.offsetHeight)
          );
        return QRCode.toCanvas(canvas, url, { width });
      })
      .catch((error: unknown) =>
        console.error("Could not render QR code", error),
      );
    return () => {
      cancelled = true;
    };
  }, [size, url]);

  if (!url) return null;

  const canvas = <canvas ref={canvasNode} style={{}} />;

  if (variant === "canvas-only") return canvas;

  const wrappedCanvas = (
    <a href={url} target={"_blank"} rel="noreferrer">
      {/* {window.isMobileDevice && <div>Tap image</div>} */}
      {canvas}
    </a>
  );

  if (variant === "href-wrapped") {
    return wrappedCanvas;
  }

  return (
    <PopupMenu
      positioning="center"
      title={url}
      button={canvas}
      contentClassName="ai-center"
      render={() => <QRCodeImage size={400} url={url} variant="canvas-only" />}
    />
  );
};
