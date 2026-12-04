import Popup from "@components/Popup/Popup";

import type { SQLHandler } from "prostgles-client";
import type {
  SingleSyncHandles,
  SyncDataItem,
} from "prostgles-client/dist/SyncedTable/SyncedTable";
import React from "react";
import type { Prgl } from "src/App";
import type { DBSchemaTableWithRenderInfo } from "src/dashboard/Dashboard/getTables";
import type { CommonWindowProps } from "../../Dashboard/Dashboard";
import type { WindowSyncItem } from "../../Dashboard/dashboardUtils";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import RTComp from "../../RTComp";
import { SQLSmartEditor } from "../../SQLEditor/SQLSmartEditor";
import { getColumnsWithInfoAndWidth } from "../tableUtils/getColumnsWithInfoAndWidth";
import { updateWCols } from "../tableUtils/tableUtils";
import { AddColumnMenu } from "./AddColumnMenu";
import { AddComputedColMenu } from "./AddComputedColumn/AddComputedColMenu";
import { ColumnList } from "./ColumnList";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import { LinkedColumn } from "./LinkedColumn/LinkedColumn";
import type { NestedColumnOpts } from "./getNestedColumnTable";

type P = {
  db: Prgl["db"];
  sql: SQLHandler | undefined;
  w: WindowSyncItem<"table">;
  nestedColumnOpts: NestedColumnOpts | undefined;
  tables: DBSchemaTableWithRenderInfo[];
  suggestions: CommonWindowProps["suggestions"];
  onClose: () => any;
  showAddCompute?: { colName?: string };
};
type S = {
  query?: {
    sql: string;
    hint?: string;
  };
  addColMenu?: Element;
  addRefColMenu?: boolean;
  w?: SyncDataItem<Required<WindowData<"table">>, { handlesOnData: true }>;
};

export class ColumnsMenu extends RTComp<P, S> {
  state: S = {
    addColMenu: undefined,
    query: undefined,
  };

  wSub?: SingleSyncHandles<Required<WindowData<"table">>, true>;

  onUnmount = () => {
    this.wSub?.$unsync();
  };

  onDelta = () => {
    const w = this.props.w;

    this.wSub ??= w.$cloneSync((w) => {
      this.setState({ w });
    });
  };

  get tableName() {
    const { nestedColumnOpts, w } = this.props;
    if (nestedColumnOpts) {
      return nestedColumnOpts.config.nested.path.at(-1)?.table;
    }

    return w.table_name;
  }

  render() {
    const { w, addColMenu, query } = this.state;
    const { db, sql, tables, nestedColumnOpts, onClose, showAddCompute } =
      this.props;
    if (!w) return null;

    let table = tables.find((t) => t.name === this.tableName);
    let cols = getColumnsWithInfoAndWidth(tables, {
      table_name: w.table_name,
      columns: w.columns,
    });
    const nestedColumnName = nestedColumnOpts?.config.name;
    const nestedColumn = cols.find(
      (column) => column.name === nestedColumnName,
    );
    const onUpdateCols = (columns: ColumnConfig[]) => {
      if (nestedColumnOpts?.type === "new") {
        throw "Not implemented";
      }
      return updateWCols(
        w,
        columns,
        nestedColumn?.nested ?
          { ...nestedColumn, nested: nestedColumn.nested }
        : undefined,
      );
    };

    if (nestedColumn) {
      if (!nestedColumn.nested) {
        return <div>Invalid nested column config</div>;
      }
      const nestedTableName = nestedColumn.nested.path.at(-1)!.table;
      table = tables.find((t) => t.name === nestedTableName);
      cols = getColumnsWithInfoAndWidth(tables, {
        table_name: nestedTableName,
        columns: nestedColumn.nested.columns,
      });
    }

    if (!table || !this.tableName) {
      return <div>{this.tableName} table not found</div>;
    }

    let popup: React.ReactNode = null;
    if (addColMenu || showAddCompute) {
      popup = (
        <AddComputedColMenu
          db={db}
          tableHandler={db[this.tableName]}
          selectedColumn={showAddCompute?.colName}
          w={w}
          anchorEl={addColMenu}
          tables={tables}
          nestedColumnOpts={nestedColumnOpts}
          onClose={() => {
            this.setState({ addColMenu: undefined });
            onClose();
          }}
        />
      );
    } else if (this.state.addRefColMenu) {
      popup = (
        <Popup title="Add Linked Data">
          <LinkedColumn column={undefined} w={w} onClose={onClose} />
        </Popup>
      );
    }

    if (query && this.props.suggestions) {
      return (
        <div className="flex-col f-1 min-h-0 p-1">
          <SQLSmartEditor
            title="Create new column"
            sql={sql!}
            query={query.sql}
            hint={query.hint}
            suggestions={this.props.suggestions}
            onCancel={() => this.setState({ query: undefined })}
            onSuccess={onClose}
          />
        </div>
      );
    }

    return (
      <div className="flex-col f-1 min-h-0">
        {popup}
        <ColumnList
          columns={cols}
          w={w}
          onClose={onClose}
          suggestions={this.props.suggestions}
          table={table}
          onChange={onUpdateCols}
        />
        <div className="flex-col p-1">
          <AddColumnMenu
            variant="detailed"
            w={w}
            db={db}
            sql={sql}
            suggestions={this.props.suggestions}
            tables={tables}
            nestedColumnOpts={nestedColumnOpts}
          />
        </div>
      </div>
    );
  }
}
