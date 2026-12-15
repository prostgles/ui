import type { DetailedFilterBase } from "@common/filterUtils";
import { MediaViewer } from "@components/MediaViewer/MediaViewer";
import { useMediaFile } from "@components/MediaViewer/useMediaFile";
import { PdfViewerWithFileTableContext } from "@components/PdfViewer/PdfViewerWithFileTableContext";
import Popup from "@components/Popup/Popup";
import React from "react";
import { DetailedCardPopup } from "../SmartCard/DetailedCardPopup";
import { SmartCardList } from "../SmartCardList/SmartCardList";
import type { SearchAllProps } from "./SearchAll";

export type SearchAllResult =
  | {
      type: "row";
      table: SearchAllProps["tables"][number];
      rowFilter: DetailedFilterBase[];
      anchorRect: DOMRectReadOnly;
    }
  | {
      type: "file";
      fileId: string;
      contentType: string | undefined;
      page: number;
      version: number | undefined;
      searchTerm: string;
      name: string | undefined;
    };

export const SearchAllResultPopup = ({
  result,
  prgl,
  onClose,
}: {
  result: SearchAllResult;
  prgl: Pick<SearchAllProps, "db" | "methods" | "sql" | "tables">;
  onClose: VoidFunction;
}) => {
  if (result.type === "file") {
    return <SearchAllFilePopup {...result} onClose={onClose} />;
  }
  return (
    <DetailedCardPopup
      prgl={prgl}
      table={result.table}
      rowFilter={result.rowFilter}
      anchorRect={result.anchorRect}
      fieldConfigs={undefined}
      columnConfig={undefined}
      showEdit={undefined}
      onClose={onClose}
      renderDetails={(props) => <SmartCardList {...props} />}
    />
  );
};

const SearchAllFilePopup = ({
  fileId,
  page,
  contentType,
  version,
  searchTerm,
  name,
  onClose,
}: Extract<SearchAllResult, { type: "file" }> & {
  onClose: VoidFunction;
}) => {
  const { url, withCredentials } = useMediaFile({ fileId });
  const sourceUrl = url && new URL(url);
  if (sourceUrl && version) {
    sourceUrl.searchParams.set("version", String(version));
  }
  if (
    sourceUrl &&
    (contentType === "application/pdf" || name?.toLowerCase().endsWith(".pdf"))
  ) {
    return (
      <PdfViewerWithFileTableContext
        url={sourceUrl.href}
        defaultPage={page}
        withCredentials={withCredentials}
        fileId={fileId}
        context={undefined}
        defaultSearch={searchTerm}
        fallbackTitle={name}
        onClose={onClose}
      />
    );
  }
  return (
    <Popup
      title={name}
      positioning="fullscreen"
      contentClassName="p-0 o-hidden flex-col"
      onClose={onClose}
    >
      {sourceUrl && (
        <MediaViewer
          url={sourceUrl.href}
          name={name}
          content_type={contentType}
        />
      )}
    </Popup>
  );
};
