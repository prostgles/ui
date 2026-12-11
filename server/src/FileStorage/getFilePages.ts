import type { filePageColumns } from "@common/managedTableSchema";
import type { TableRowFromColumnDefinitions } from "prostgles-server/dist/TableConfig/TableRowFromColumnDefinitions";

export type FilePage = Pick<
  TableRowFromColumnDefinitions<typeof filePageColumns>,
  "page_number" | "page_text" | "text_format" | "segments"
>;

type BBox = {
  l: number;
  t: number;
  r: number;
  b: number;
  coord_origin: string;
};
type Provenance = { page_no: number; bbox: BBox; charspan?: [number, number] };
type Item = {
  label?: string;
  marker?: string;
  content_layer?: string;
  self_ref?: string;
  text?: string;
  prov?: Provenance[];
  children?: { $ref: string }[];
  data?: { table_cells: { text: string; bbox?: BBox }[] };
};
export type AnnotationDocument = {
  pages: Record<string, { size: { width: number; height: number } }>;
  texts?: Item[];
  tables?: Item[];
  groups?: Item[];
  pictures?: Item[];
  body?: Item;
  furniture?: Item;
};

export const getFilePages = (
  document: AnnotationDocument | null,
  markdownPages: (string | null)[] | null = null,
): FilePage[] => {
  const pages = new Map(
    Object.keys(document?.pages ?? {}).map((key) => {
      const page_number = Number(key);
      return [page_number, createDoclingPage(page_number)] as const;
    }),
  );
  if (!document || !pages.size) {
    return (markdownPages ?? []).flatMap((page_text, index): FilePage[] =>
      page_text === null ?
        []
      : [
          {
            page_number: index + 1,
            page_text,
            text_format: "markdown",
            segments: null,
          },
        ],
    );
  }
  const items = [
    ...(document.texts ?? []),
    ...(document.tables ?? []),
    ...(document.groups ?? []),
    ...(document.pictures ?? []),
  ];
  const byRef = new Map(items.map((item) => [item.self_ref, item]));
  const visited = new Set<Item>();
  const append = (
    page: ReturnType<typeof createDoclingPage>,
    value: string,
    bbox: BBox,
  ) => {
    if (!value.trim()) return;
    if (page.page_text) page.page_text += "\n";
    const start = page.page_text.length;
    page.page_text += value;
    page.segments.push({
      start,
      end: page.page_text.length,
      bounds: {
        x: bbox.l,
        y:
          bbox.coord_origin === "BOTTOMLEFT" ?
            document.pages[page.page_number]!.size.height - bbox.t
          : bbox.t,
        width: bbox.r - bbox.l,
        height: Math.abs(bbox.b - bbox.t),
      },
    });
  };
  const visit = (item: Item, excluded = false) => {
    if (visited.has(item)) return;
    visited.add(item);
    excluded ||=
      item === document.furniture ||
      item.content_layer === "furniture" ||
      item.label === "page_header" ||
      item.label === "page_footer";
    for (const prov of excluded ? [] : (item.prov ?? [])) {
      const page = pages.get(prov.page_no);
      if (!page) continue;
      if (item.text !== undefined) {
        let value =
          prov.charspan ? item.text.slice(...prov.charspan) : item.text;
        const marker =
          !prov.charspan || prov.charspan[0] === 0 ? item.marker?.trim() : null;
        if (marker) value = `${marker} ${value.trimStart()}`;
        append(page, value, prov.bbox);
      } else if (item.data) {
        for (const cell of item.data.table_cells)
          append(page, cell.text, cell.bbox ?? prov.bbox);
      }
    }
    for (const child of item.children ?? []) {
      const childItem = byRef.get(child.$ref);
      if (childItem) visit(childItem, excluded);
    }
  };
  if (document.furniture) visit(document.furniture);
  if (document.body) visit(document.body);
  items.forEach((item) => visit(item));
  return Array.from(pages.values());
};

const createDoclingPage = (page_number: number) => {
  const segments: NonNullable<FilePage["segments"]> = [];
  return {
    page_number,
    page_text: "",
    text_format: "text",
    segments,
  } satisfies FilePage;
};
