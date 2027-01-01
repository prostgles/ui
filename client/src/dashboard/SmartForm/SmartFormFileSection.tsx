import Btn from "@components/Btn";
import {
  FileInput,
  getLocalMedia,
  type LocalMedia,
} from "@components/FileInput/FileInput";
import { FlexRowWrap } from "@components/Flex";
import { downloadMediaFile } from "@components/MediaViewer/downloadMediaFile";
import type { FilesTableRow } from "@components/MediaViewer/managedTableUtils";
import { MediaViewer } from "@components/MediaViewer/MediaViewer";
import { useMediaFile } from "@components/MediaViewer/useMediaFile";
import { mdiDownload, mdiFileReplaceOutline } from "@mdi/js";
import { getKeys, getObjectEntries, omitKeys } from "prostgles-types";
import React, { useRef } from "react";
import { DoclingDocumentViewerPopupBtn } from "../AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/DoclingConvertedDocument/DoclingDocumentViewerPopupBtn";
import type { SmartFormProps } from "./SmartForm";
import type { NewRowDataHandler } from "./SmartFormNewRowDataHandler";

type P = Pick<SmartFormProps, "db" | "tables"> & {
  savedRow: Partial<FilesTableRow> | undefined;
  selectedFile: LocalMedia | undefined;
  newRowDataHandler: NewRowDataHandler | undefined;
};

export const SmartFormFileSection = ({
  savedRow,
  selectedFile,
  newRowDataHandler,
  db,
  tables,
}: P) => {
  const replaceInput = useRef<HTMLInputElement>(null);
  const { url, withCredentials } = useMediaFile(
    savedRow?.id ? { fileId: savedRow.id } : { url: undefined },
  );
  const setFile = (file: LocalMedia) => {
    if (!newRowDataHandler) return;
    const pendingRow = newRowDataHandler.getNewRow();
    for (const [column, value] of getObjectEntries(file)) {
      pendingRow[column] = { type: "column", value };
    }
    newRowDataHandler.setNewRow(pendingRow);
  };

  if (savedRow?.id && !selectedFile) {
    return (
      <FlexRowWrap className="gap-p5">
        <MediaViewer
          variant="button"
          style={{ flex: "none" }}
          fileId={savedRow.id}
          name={savedRow.original_name}
          content_type={savedRow.content_type}
        />
        {url && (
          <Btn
            iconPath={mdiDownload}
            variant="faded"
            onClickPromise={() =>
              downloadMediaFile(url, savedRow.original_name, withCredentials)
            }
          >
            Download
          </Btn>
        )}
        <DoclingDocumentViewerPopupBtn
          fileRow={savedRow}
          db={db}
          tables={tables}
        />
        {newRowDataHandler && (
          <>
            <Btn
              iconPath={mdiFileReplaceOutline}
              variant="faded"
              onClick={() => replaceInput.current?.click()}
            >
              Replace
            </Btn>
            <input
              hidden
              type="file"
              ref={replaceInput}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) setFile(getLocalMedia(file));
              }}
            />
          </>
        )}
      </FlexRowWrap>
    );
  }

  if (!newRowDataHandler) return null;
  return (
    <FileInput
      className="mt-p5 f-0 min-w-0"
      maxFileCount={1}
      media={selectedFile ? [selectedFile] : []}
      onAdd={([file]) => {
        if (file) setFile(file);
      }}
      onDelete={(file) => {
        newRowDataHandler.setNewRow(
          omitKeys(newRowDataHandler.getNewRow(), getKeys(file)),
        );
      }}
    />
  );
};
