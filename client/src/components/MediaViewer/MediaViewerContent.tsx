import type { ContentTypes } from "@common/columnDisplayFormat.schema";
import Btn from "@components/Btn";
import { getFileIconInfo } from "@components/FileTree/FileIcon";
import Popup from "@components/Popup/Popup";
import { mdiFileDocumentOutline } from "@mdi/js";
import React, { useContext, useState } from "react";
import { PrglContext } from "@pages/ProjectConnection/PrglContextProvider";
import { useOnErrorAlert } from "../AlertProvider";
import { FlexCol } from "../Flex";
import type { MediaViewerProps } from "./MediaViewer";
import { getFilePreview, type FilePreview } from "../PdfViewer/getFilePreview";
import { PdfViewerWithFileTableContext } from "../PdfViewer/PdfViewerWithFileTableContext";
import { downloadMediaFile } from "./downloadMediaFile";
import { useMediaFile } from "./useMediaFile";

export type ValidContentType = (typeof ContentTypes)[number];
export type UrlInfo = {
  raw: string;
  validated: string;
  forDisplay: string;
  content_type?: string; // If undefined then show as URL
  type?: ValidContentType;
};

type P = Pick<MediaViewerProps, "context" | "variant"> & {
  title: string | undefined;
  subTitle: string | undefined;
  contentOnly: boolean;
  urlInfo: UrlInfo | undefined;
  fileId: string | undefined;
  isFocused: boolean;
  style: React.CSSProperties | undefined;
  setIsFocused: (isFocused: boolean) => void;
  isLoading?: boolean;
};

export const MediaViewerContent = ({
  contentOnly = false,
  isFocused,
  setIsFocused,
  urlInfo,
  fileId: knownFileId,
  style,
  title,
  subTitle,
  variant,
  context,
  isLoading,
}: P) => {
  const { fileId, withCredentials, openLocalFile } = useMediaFile(
    knownFileId ? { fileId: knownFileId } : { url: urlInfo?.validated },
  );
  const prgl = useContext(PrglContext);
  const { onErrorAlert } = useOnErrorAlert();
  const [expanded, setExpanded] = useState<
    | { url: string; type: "document"; preview?: FilePreview }
    | { url: string; type: "iframe" }
  >();
  if (!urlInfo) return null;

  const { validated: url, type = "", content_type } = urlInfo;
  const openDocument = async () => {
    if (
      content_type === "application/pdf" ||
      context?.table.managedTableType === "file-annotations"
    ) {
      setExpanded({ url, type: "document" });
      return true;
    }
    if (!fileId || !prgl || (type && type !== "image")) {
      return false;
    }
    const preview = await getFilePreview(prgl, fileId, url, content_type);
    if (!preview.source.pages.size) {
      return false;
    }
    setExpanded({ url, type: "document", preview });
    return true;
  };
  const inlineType = variant === "button" ? undefined : type;
  let mediaContent: React.ReactNode = null;
  if (url) {
    const commonProps = {
      style: {
        minHeight: 0,
        flex:
          type === "audio" ? "none"
          : type === "image" ? undefined
          : 1,
        maxWidth: "100%",
        maxHeight: "100%",
        objectFit: "contain",
        ...(isFocused && contentOnly ? {} : style),
        ...(type === "audio" &&
          isFocused && {
            margin: "2em",
            border: "unset",
          }),
        ...(type === "audio" && {
          display: "block",
          objectFit: undefined,
          minHeight: undefined,
          maxWidth: "99vw",
          minWidth: "399px",
          height: "60px",
          width: "400px",
          border: "unset",
          flex: 1,
        }),
      } satisfies React.CSSProperties,
    } as const;
    if (inlineType === "image") {
      mediaContent = (
        <img
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            void onErrorAlert(async () => {
              if (isFocused || !(await openDocument())) {
                setIsFocused(!isFocused);
              }
            });
          }}
          className="pointer"
          loading="lazy"
          src={url}
          {...commonProps}
        />
      );
    } else if (inlineType === "video") {
      mediaContent = (
        <video {...commonProps} controls src={url} preload="metadata"></video>
      );
    } else if (inlineType === "audio") {
      mediaContent = <audio {...commonProps} controls src={url} />;
    } else if (!isFocused && url) {
      const fileIconInfo = getFileIconInfo(url, content_type);
      mediaContent = (
        <FlexCol className="f-0 gap-p25 max-w-full">
          <Btn
            variant="faded"
            iconProps={{
              path: fileIconInfo?.iconPath ?? mdiFileDocumentOutline,
              color: fileIconInfo?.color,
            }}
            size={variant === "thumbnail" ? "large" : undefined}
            loading={isLoading && "allow-clicking"}
            value={content_type ?? "Not found"}
            title={isLoading ? "Extracting metadata..." : (content_type ?? url)}
            className="max-w-full"
            onClickPromise={async (e) => {
              e.stopPropagation();
              e.preventDefault();
              if (await openDocument()) {
                return;
              }
              if (type) {
                setIsFocused(true);
              } else if (
                content_type &&
                renderableContentTypes.includes(content_type)
              ) {
                setExpanded({ url, type: "iframe" });
              } else {
                if (await openLocalFile?.()) return;
                await downloadMediaFile(url, title, withCredentials);
              }
            }}
            children={
              variant === "button" ? "Preview"
              : variant === "thumbnail" ?
                undefined
              : title ||
                (urlInfo.content_type ? content_type : (
                  urlInfo.forDisplay.slice(0, 100)
                ))

            }
          />
          {expanded?.type === "iframe" && expanded.url === url && (
            <Popup
              title={title ?? urlInfo.forDisplay}
              subTitle={subTitle}
              positioning="fullscreen"
              onClose={() => setExpanded(undefined)}
              contentClassName="p-0"
            >
              <iframe
                src={url}
                style={{
                  minHeight: 0,
                  flex: 1,
                  width: "100%",
                  border: "none",
                }}
              />
            </Popup>
          )}
        </FlexCol>
      );
    }
  }

  if (!contentOnly) {
    return (
      <div
        className={`MediaViewer relative f-1 noselect flex-row min-h-0 ai-center`}
        data-command="MediaViewer"
        style={style}
      >
        {mediaContent}
        {expanded?.type === "document" && expanded.url === url && (
          <PdfViewerWithFileTableContext
            url={url}
            fileId={fileId}
            loadedPreview={expanded.preview}
            contentType={content_type}
            context={context}
            fallbackTitle={title ?? urlInfo.forDisplay}
            onClose={() => setExpanded(undefined)}
            withCredentials={withCredentials}
          />
        )}
        {inlineType === "video" && (
          <div
            className={"absolute w-full h-full pointer"}
            style={{ zIndex: 1, inset: 0 }}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setIsFocused(true);
            }}
          />
        )}
      </div>
    );
  }
  return mediaContent;
};

const renderableContentTypes = [
  // PDF Documents
  "application/pdf",

  "text/plain",
  "application/json",
  "text/xml",
  "application/xml",
  "application/xhtml+xml",

  // Office Documents (with plugins or modern browsers)
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",

  // Rich Text
  "application/rtf",
  "text/rtf",

  // 3D Models (modern browsers)
  "model/gltf+json",
  "model/gltf-binary",

  // Markdown (some contexts)
  "text/markdown",
  "text/x-markdown",
];
