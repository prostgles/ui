import React from "react";
import type { DoclingDocument } from "./DoclingDocument";
import { DoclingTextBox } from "./DoclingTextBox";

export const DoclingText = ({
  texts,
  page,
}: Pick<DoclingDocument, "texts"> & {
  page: DoclingDocument["pages"][string];
}) => (
  <>
    {texts.map(({ prov, orig, self_ref }) => {
      const source = prov.find((p) => p.page_no === page.page_no);
      if (!source) {
        return null;
      }
      return (
        <DoclingTextBox
          key={self_ref}
          bbox={source.bbox}
          pageSize={page.size}
          showOnHover={!!page.image}
          text={orig}
        />
      );
    })}
  </>
);
