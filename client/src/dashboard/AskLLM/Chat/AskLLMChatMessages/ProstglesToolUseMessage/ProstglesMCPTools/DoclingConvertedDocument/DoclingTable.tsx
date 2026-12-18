import React from "react";
import type { DoclingDocument } from "./DoclingDocument";
import { DoclingTextBox, getDoclingBoxStyle } from "./DoclingTextBox";

type PageType = DoclingDocument["pages"][string];

export const DoclingTable = ({
  tables,
  page,
}: Pick<DoclingDocument, "tables"> & {
  page: PageType;
}) => {
  const pageNo = page.page_no;

  const pageTables = tables.filter((tbl) =>
    tbl.prov.some((p) => p.page_no === pageNo),
  );

  return (
    <>
      {pageTables.map((table, tableIdx) => {
        const tableProv = table.prov.find((p) => p.page_no === pageNo);
        if (!tableProv) {
          return null;
        }

        const { image } = table;
        return (
          <React.Fragment key={table.self_ref + ":" + tableIdx}>
            <div
              className={image ? "show-on-hover " : ""}
              title={"Table " + (tableIdx + 1)}
              style={{
                ...getDoclingBoxStyle(tableProv.bbox, page.size),
                pointerEvents: "none",
                outline: "2px solid rgba(0, 123, 255, 0.9)",
                background: "rgba(0, 123, 255, 0.08)",
              }}
            />
            {table.data.table_cells.map((cell, cellIdx) => (
              <DoclingTextBox
                key={table.self_ref + ":cell:" + cellIdx}
                bbox={cell.bbox}
                pageSize={page.size}
                showOnHover={!!image}
                text={cell.text}
              />
            ))}
          </React.Fragment>
        );
      })}
    </>
  );
};
