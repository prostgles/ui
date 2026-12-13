import React from "react";
import type { ProstglesTableColumn } from "../tableUtils/getTableCols";
import { RenderColumn, type RenderColumnProps } from "./RenderColumn";

export const onRenderColumn =
  (props: RenderColumnProps): ProstglesTableColumn["onRender"] =>
  ({ row }) => <RenderColumn {...props} row={row} />;
