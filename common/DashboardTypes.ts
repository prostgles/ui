import { getDetailedFilterOperators } from "./filterOperators";

/**
 * Keep these declarations self-contained. The dashboard tool distributes this file on its own.
 * IMPORTANT: all table names in this file MUST be after quote_ident() has been applied.
 * For example, MY_Table will appear as '"MY_Table"' in any of the table name related properties below.
 */
export type LayoutItem = {
  /**
   * UUID of the window
   */
  id: string;
  title?: string;
  type: "item";
  /**
   * Table name after quote_ident() has been applied.
   * This means that any table names with uppercase letters or special characters will be quoted.
   * @example
   *  '"MY_Table"'
   *  'my_table'
   */
  tableName: string | null;
  viewType: "table" | "map" | "timechart" | "sql" | "barchart" | "method";
  /**
   * Flex size of the item
   */
  size: number;
  isRoot?: boolean;
};
export type LayoutGroup = {
  id: string;
  size: number;
  isRoot?: boolean;
} & (
  | {
      /**
       * Flex direction of the group
       */
      type: "row" | "col";
      items: LayoutConfig[];
    }
  | {
      /**
       * Will display windows as tabs
       */
      type: "tab";
      items: LayoutItem[];
      /**
       * UUID of the currently shown window
       */
      activeTabKey: string | undefined;
    }
);

export type LayoutConfig = LayoutItem | LayoutGroup;

/**
 * This will render a time chart for each row in the table.
 * Useful for showing and comparing time series data for multiple entities
 */
type LinkedDataChart = {
  chart: {
    type: "time";
    yAxis: {
      colName: string;
      funcName: "$avg" | "$sum" | "$min" | "$max" | "$count";
      isCountAll: boolean;
    };
    dateCol: string;
  };
};

/**
 * This will render nested rows for each row in the table.
 */
type LinkedDataTable = {
  limit: number;
  columns: (TableColumn & {
    /** Render a value as a button opening its contributing records; useful for aggregates. */
    display?: "drillable-records";
  })[];
  /** Defaults to values. Record summaries use the linked table's card configuration. */
  display?:
    | {
        type: "values";
        /** Auto hides labels for one column and places them above multiple columns. */
        labels?: "auto" | "none" | "inline" | "above";
      }
    | { type: "drillable-records"; useFallbackAsLabel?: boolean };
};

/**
 * Join to linked table.
 */
type TableJoin = {
  /**
   * Join columns.
   * property = root table (or previous table) column name
   * value = linked table column name
   * @example
   * path: {
   *   on: [{ user_id: "id" }]
   *   table: "users"
   * }
   */
  on: Record<string, string>[] | string;
  params?: Record<string, unknown>;
  reversed?: boolean;
  /**
   * Linked table name
   */
  table: string;
};

/**
 * Show linked data from other tables that are linked to this column through foreign keys
 */
type LinkedData = {
  /** Parent-table column to display when the join returns no rows. */
  fallbackColumn?: string;
  /**
   * Type of join to use when linking tables. Defaults to "left" if not specified.
   */
  joinType?: "left" | "inner";
  /**
   * Join to linked table.
   * Last table in the path is the target table that columns will refer to.
   */
  path: TableJoin[];
} & (LinkedDataChart | LinkedDataTable);

type Comparator = "$eq" | "$ne" | "$lt" | "$lte" | "$gt" | "$gte";

export type BaseFilter = {
  minimised?: boolean;
  disabled?: boolean;
};
export const JOINED_FILTER_TYPES = [
  "$existsJoined",
  "$notExistsJoined",
] as const;

type BasicFilter = BaseFilter & {
  /**
   * Column name
   */
  fieldName: string;
} & (
    | {
        type: "$in";
        value: (string | null)[];
      }
    | {
        /** Not in */
        type: "$nin";
        value: (string | null)[];
      }
    | {
        type: Comparator;
        value: string;
      }
  );

type ComplexColumnFilterFunction =
  | {
      /**
       * Age to current day
       * Implemented as pg_catalog.age(column)
       */
      $age: [
        /**
         * Column name with a timestamp / date value
         */
        string,
      ];
    }
  | {
      /**
       * Age to current timestamp
       * Implemented as pg_catalog.age(now(), column)
       */
      $ageNow: [
        /**
         * Column name with a timestamp / date value
         */
        string,
      ];
    };
type ComplexColumnFilter = {
  $filter: [ComplexColumnFilterFunction, Comparator, string | null];
};

type ColumnFilter = BasicFilter | ComplexColumnFilter;

/**
 * Filter that matches rows based on existence of related rows in another table
 */
type JoinedFilter = Record<
  (typeof JOINED_FILTER_TYPES)[number],
  {
    path: TableJoin[];
    /**
     * Filter that will be applied to the joined table (last table in the path)
     */
    filter: ColumnFilter;
  }
>;

type FilterItem = ColumnFilter | JoinedFilter;

export type Filter =
  | FilterItem
  | {
      $and: FilterItem[];
    }
  | {
      $or: FilterItem[];
    };

export type ContextValue = {
  objectName: "user";
  objectPropertyName: string;
};

type ComplexFilterDetailed =
  | {
      type: "controlled";
      funcName: string | undefined;
      argsLeftToRight: boolean;
      comparator: string;
      otherField?: string | null;
    }
  | {
      type: "$filter";
      leftExpression: Record<string, any>;
    };
export type DetailedFilterField<SearchExpression> = BaseFilter & {
  fieldName: string;
  /** Restrict a term search to configured columns, including joined columns. */
  searchColumns?: FilterSearchColumn<SearchExpression>[];
  matchCase?: boolean;
  type?: FilterType;
  value?: any;
  contextValue?: ContextValue;
  ftsFilterOptions?: {
    lang: string;
  };
  complexFilter?: ComplexFilterDetailed;
};
export const DETAILED_FILTER_OPERATORS = getDetailedFilterOperators();
export type FilterType = (typeof DETAILED_FILTER_OPERATORS)[number];

export type FilterSearchColumn<SearchExpression> = {
  name: string;
  mappedKeys?: string[];
  expression?: SearchExpression;
  path?: TableJoin[];
  filter?: DetailedFilter<SearchExpression>[];
};
export type DetailedFilter<SearchExpression> =
  | DetailedFilterField<SearchExpression>
  | DetailedJoinedFilter<SearchExpression>;

export type DetailedJoinedFilter<
  SearchExpression = Record<`$${string}`, unknown>,
> = BaseFilter & {
  type: (typeof JOINED_FILTER_TYPES)[number];
  path: (string | (Pick<TableJoin, "table"> & Partial<TableJoin>))[];
  filter:
    | DetailedFilterField<SearchExpression>
    | DetailedFilterGroup<SearchExpression>;
};

type DetailedFilterGroupItem<SearchExpression> =
  DetailedFilter<SearchExpression> | DetailedFilterGroup<SearchExpression>;
export type DetailedFilterGroup<SearchExpression> =
  | { $and: DetailedFilterGroupItem<SearchExpression>[] }
  | { $or: DetailedFilterGroupItem<SearchExpression>[] };

type Filtering = {
  filter?: (FilterItem | DetailedJoinedFilter)[];
  /** Defaults to AND */
  filterOperand?: "AND" | "OR";

  /**
   * Predefined quick filters that the user can toggle on/off
   * These are shown in the filter bar under "Quick Filters"
   * MUST ENSURE FILTER VALUES FOR FOREIGN KEYS EXIST IN THE DATABASE
   */
  quickFilterGroups?: {
    [groupName: string]: {
      toggledFilterName?: string;
      filters: {
        [filterName: string]: Filter;
      };
    };
  };
};

export const COLUMN_BUTTON_VARIANTS = [
  "text",
  "faded",
  "filled",
  "outline",
  "card",
] as const;

export const UNIT_SCALES = [
  {
    base: 1000,
    signed: false,
    units: ["B", "KB", "MB", "GB", "TB", "PB", "EB"],
  },
  {
    base: 1024,
    signed: false,
    units: ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"],
  },
  { base: 1000, signed: true, units: ["W", "kW", "MW", "GW", "TW"] },
] as const;
export type SourceUnit = (typeof UNIT_SCALES)[number]["units"][number];

type BarchartRangeBound = number | { column: string };

/** Both bounds accept a number or a numeric column from the same row. */
export type BarchartRange = {
  min: BarchartRangeBound;
  max: BarchartRangeBound;
};

export type TableColumn = {
  show?: boolean;
  /**
   * Column name as it appears in the database.
   * For nested columns this can be anything. Use the table name or a more descriptive name.
   */
  name: string;
  /**
   * Display label; does not change the database column name.
   * */
  label?: string;
  /**
   *
   */
  computedConfig?:
    | {
        /**
         * Table column that this computed column is based on.
         */
        column: string;
        aggregation: "sum" | "avg" | "min" | "max" | "count";
      }
    | {
        aggregation: "countAll";
      };

  /**
   * Show linked data from other tables that are linked to this column through foreign keys.
   * If defined then "name" from above should be used as a label for the nested data.
   */
  nested?: LinkedData;

  /**
   * Column width in pixels
   */
  width: number;

  /**
   * Column style colors: prefer these theme-aware CSS variables over raw hex/rgb colors.
   * Use only the variable names listed here; do not invent color names or shades.
   * Text, borders and bars:
   * var(--red), var(--pink), var(--purple), var(--blue),
   * var(--indigo), var(--green), var(--yellow), var(--gray).
   * Chip/cell backgrounds and scale endpoints:
   * var(--light-red), var(--light-pink), var(--light-purple), var(--light-blue),
   * var(--light-indigo), var(--light-green), var(--light-yellow), var(--light-gray).
   * Pair matching foreground/background colors. The light- prefix means a subtle background in either theme.
   * Defaults: var(--text-0) for normal text, var(--text-1) for muted text,
   * var(--bg-color-0) for the surface background, var(--b-color) for neutral borders,
   * and var(--active) for the default bar color.
   * The conditional shorthand below accepts bare color names and applies the matching foreground/background pair.
   */
  styling?: (
    | { type: "None" }
    | {
        type: "Fixed";
        textColor?: string;
        chipColor?: string;
        cellColor?: string;
        borderColor?: string;
      }
    | {
        type: "conditional";
        /** Column whose values determine the colour, including a linked aggregate's grouping column. */
        column?: string;
        conditions: {
          chipColor:
            | "red"
            | "pink"
            | "purple"
            | "blue"
            | "indigo"
            | "green"
            | "yellow"
            | "gray";
          operator: "=" | "!=" | ">" | "<" | ">=" | "<=";
          value: string;
        }[];
      }
    | {
        type: "Icons";
        /**
         * Column value will be mapped to a mdi icon name.
         * @example:
         * {
         *   bar: "GlassCocktail";
         * }
         */
        valueToIconMap: Record<string, string>;
      }
    | {
        /**
         * Column value will be rendered as a horizontal bar with length proportional to the value.
         * For linked values, set styling on each numeric child in nested.columns.
         * @example A restaurant's linked order count, styled as a bar and clickable to view its orders:
         * {
         *   "name": "orders",
         *   "width": 150,
         *   "nested": {
         *     "columns": [
         *       {
         *         "name": "Order count",
         *         "width": 150,
         *         "computedConfig": { "aggregation": "countAll" },
         *         "display": "drillable-records",
         *         "styling": {
         *           "type": "Barchart",
         *           "barColor": "var(--blue)",
         *           "textColor": "var(--text-0)",
         *           "buttonVariant": "text"
         *         }
         *       }
         *     ],
         *     "path": [
         *       { "on": [{ "id": "restaurant_id" }], "table": "orders" }
         *     ],
         *     "joinType": "left",
         *     "limit": 1,
         *     "display": { "type": "values", "labels": "none" }
         *   }
         * }
         */
        type: "Barchart";
        barColor?: string;
        textColor?: string;
        /** Show the numeric value and the range maximum, e.g. 3/30GB. */
        showTotal?: boolean;
        /** Numeric bounds, each a number or a column from this row. Omit for automatic scaling.
         * @example { min: 0, max: { column: "capacity" } }
         */
        range?: BarchartRange;
      }
    | {
        /**
         * Column value will be rendered with a background color based on the value. The color is determined by dividing the range between min and max into equal segments and assigning a color to each segment.
         * For linked values, set styling on each numeric child in nested.columns.
         */
        type: "Scale";
        barColor?: string;
        textColor?: string;
        minColor?: string;
        maxColor?: string;
      }
  ) & {
    fontWeight?: "normal" | "bold";
    /** Multi-field drillable record summaries default to cards. Reference values use text or their configured chip style. */
    buttonVariant?: (typeof COLUMN_BUTTON_VARIANTS)[number];
  };

  /**
   * If set, column value will rendered in a specific way
   */
  format?:
    | { type: "NONE" }
    | {
        type: "Mapped";
        params: {
          column?: string;
          values: Record<
            string,
            { title: string } & Pick<ActionButtonState, "icon" | "color">
          >;
          defaultIcon?: string;
        };
      }
    | { type: "Action"; params: ActionColumnParams }
    | {
        type: "ActionColumns";
        params: {
          actions: (
            | { columnName: string }
            | { methodsForJobColumn: string }
            | ActionColumnParams
          )[];
        };
      }
    | { type: "Color" }
    | {
        /** Name initials in a circle. Uses this column's full name when name columns are unset. */
        type: "Avatar";
        params?: { firstNameColumn?: string; lastNameColumn?: string };
      }
    | {
        /** Render a URL with optional fixed link text or a separate destination column. */
        type: "URL";
        params?: URLFormatParams;
      }
    | {
        /**
         * Column value will be rendered as a link with specific behaviour
         */
        type: "Email" | "Tel";
      }
    | {
        /**
         * Render column value as a scannable QR code image
         */
        type: "QR Code";
      }
    | {
        /** Display large numbers with metric prefixes (e.g. 1.2K) */
        type: "Metric Prefix";
      }
    | {
        /** Display a value already expressed as a percentage (12.5 → 12.5%). */
        type: "Percentage";
      }
    | {
        /** Scale file sizes or power to readable units (e.g. 1,500 MW → 1.5 GW). */
        type: "Unit";
        params: { sourceUnit: SourceUnit };
      }
    | {
        /**
         * Render column value with a currency symbol
         */
        type: "Currency";
        params:
          | {
              mode: "Fixed";
              /** @example "USD" */
              currencyCode: string;
              metricPrefix?: boolean;
            }
          | {
              mode: "From column";
              /** Column which contains the currency code  */
              currencyCodeField: string;
              metricPrefix?: boolean;
            };
      }
    | {
        /** Display the timestamp value as an age. Short variant (default) shows top two biggest units */
        type: "Age";
        params?: AgeFormatParams;
      }
    | {
        type: "Stopwatch";
        params: {
          startColumn: string;
          endColumn: string;
          showTenths?: boolean;
        };
      }
    | {
        /**
         * Render column value as Markdown content.
         * Will show first few lines of the content with an expand button.
         */
        type: "Markdown";
      }
    | {
        /**
         * Same as "Markdown" but will show a popup with the full content when clicked.
         * Only use this when the content is not of importance for immediate viewing.
         */
        type: "MarkdownPopup";
      }
    | {
        /** Basic HTML formatting, lists and tables with restricted inline colours, typography, spacing, borders and sizing. Content is clipped to its container. Positioning, transforms, URLs, custom properties, scripts, style tags, links, media, SVG, forms, embeds and other attributes are removed. Sanitisation cannot be disabled. No parameters are needed. */
        type: "HTML";
      }
    | {
        /** Displays the media from URL. Accepted formats: image, audio or video. Media/Mime type will be used from headers */
        type: "Media";
      }
    | {
        /** Display process logs */
        type: "Logs";
      }
    | {
        /** Used internally in files table. Ignore */
        type: "DoclingDocument";
      }
    | {
        /** Show a nested JSON value as a button opening the full JSON. */
        type: "JSON Summary";
        params: { path: string[] };
      }
    | {
        type: "JSON Diff" | "Text Diff";
        params: { oldColumn: string; newColumn: string };
      };
};

export type AgeFormatParams = {
  variant: "short" | "full";
  /** Show the date and time above the age. */
  showTimestamp?: boolean;
  showAgo?: boolean;
  /** Show seconds only for intervals shorter than one minute. Defaults to true. */
  hideSecondsAfterMinute?: boolean;
};

export type URLFormatParams = {
  /** Column supplying the URL or template value. Defaults to this column. */
  urlColumn?: string;
  /** Replace each {value} with the URL-encoded value of urlColumn or this column. */
  urlTemplate?: string;
  /** Fixed link text. Empty or unset uses this column's value. */
  linkText?: string;
};

type ActionColumnParams = {
  methodName: string;
  argName?: string;
  runImmediately?: boolean;
  mustConfirm?: boolean;
  joinPath?: TableJoin[];
  conditions?: {
    filter: { $and: Record<string, any>[] } | { $or: Record<string, any>[] };
    value: ActionButtonState;
  }[];
  defaultValue?: ActionButtonState;
};

type ActionButtonState = {
  text?: string;
  icon?: string;
  cardPlacement?: "header" | "body";
  variant?: "text" | "icon" | "faded" | "filled" | "outline";
  color?:
    | "default"
    | "action"
    | "danger"
    | "warn"
    | "green"
    | "indigo"
    | "inherit"
    | "transparent"
    | "white";
  disabledInfo?: string;
  isLoading?: boolean;
};

export type TableViewAs =
  | { type: "table" }
  | { type: "json" }
  | {
      type: "card";
      hideCardFieldNames?: boolean;
      cardRows?: number;
      hideEmptyCardCells?: boolean;
      cardCellMinWidth?: string;
      cardGroupBy?: string;
      cardOrderBy?: string;
      maxCardRowHeight?: number;
      maxCardWidth?: string;
    };

export type TableWindowInsertModel = Filtering & {
  id: string;
  type: "table";
  showFilters?: boolean;
  /**
   * Optional title that will be shown in the window header (Defaults to table_name).
   * Supports template variable ${rowCount} which will be replaced with the actual number of rows in the table.
   */
  title?: string;
  table_name: string;
  /** Display rows as a table, cards or JSON. Defaults to a table. */
  viewAs?: TableViewAs;
  /** Omitted or empty uses table defaults. Otherwise, only listed columns are shown unless show is false. */
  columns?: TableColumn[];

  /**
   * Sort order when of type 'table'
   */
  sort?:
    | null
    | {
        /**
         * Column name
         */
        key: string;
        asc: boolean;
        nulls: "first" | "last";
      }[];
};

type LayerDataSource =
  | (Filtering & {
      type: "local-table";
      table_name: string;
      /**
       * Join to linked table (table_name is root table).
       * The charted columns must be from the end table while the filters are from the root table (table_name).
       */
      joinPath?: TableJoin[];
    })
  | {
      type: "sql";
      sql: string;
    };

/**
 * Shows GEOGRAPHY/GEOMETRY data on a map
 */
export type MapWindowInsertModel = {
  id: string;
  type: "map";
  /** OpenStreetMap basemap. Defaults to raster tiles. */
  basemap?: "raster" | "vector";
  hideLayersBtn?: boolean;
  title?: string;
  layers: ((
    | LayerDataSource
    | {
        /** Use an existing table window's rows and filters as the map layer source. */
        type: "table";
        windowId: string;
        joinPath?: TableJoin[];
      }
  ) & {
    title?: string;
    /**
     * Column name with GEOGRAPHY/GEOMETRY data
     */
    geoColumn: string;
  })[];
};

/**
 * Allows user to write and excute custom SQL queries with results displayed in a table
 */
export type SqlWindowInsertModel = {
  id: string;
  name: string;
  type: "sql";
  sql: string;
};

/**
 * Shows a time chart
 */
export type TimechartWindowInsertModel = {
  id: string;
  type: "timechart";
  title?: string;
  layers: (LayerDataSource & {
    title?: string;
    dateColumn: string;
    /**
     * Prefer to use groupByColumn instead of multiple layers that are based on the same table and column config.
     * Will group by the specified column and show a separate line for each group in the time chart.
     * Used together with groupByColumnColors, the column values will be mapped to the specified colors in the chart legend and lines. If not specified, colors will be assigned automatically.
     */
    groupByColumn?: string;
    groupByColumnColors?: { value: unknown; color: string }[];
    yAxis:
      | "count(*)"
      | {
          aggregation: "sum" | "avg" | "min" | "max" | "count";
          column: string;
        };
  })[];
  /**
   * Whether to use a shared y-axis for all layers or a separate y-axis for each layer.
   * defaults to "multiple" (separate y-axis for each layer)
   */
  yScaleMode?: "single" | "multiple";
};

export type BarchartWindowInsertModel = {
  id: string;
  type: "barchart";
  title?: string;
  labelColumn: string;
  numericAxis: {
    column: string;
    aggregation: "sum" | "avg" | "min" | "max" | "count" | "count(*)";
    /**
     * Join to linked table (table_name is root table).
     * The numericAxis.column must be from the end table while the filters are from the root table (table_name).
     */
    joinPath?: TableJoin[];
  };
} & (
  | (Filtering & {
      table_name: string;
    })
  | {
      sql: string;
    }
);

export type MethodWindowInsertModel = {
  id: string;
  type: "method";
  method_name: string;
  name?: string;
};

export type WindowInsertModel =
  | MethodWindowInsertModel
  | MapWindowInsertModel
  | SqlWindowInsertModel
  /**
   * Prefer to use the TableWindowInsertModel for barcharts as it can contain more contextual data.
   */
  | TableWindowInsertModel
  | TimechartWindowInsertModel
  | BarchartWindowInsertModel;

export type WorkspaceInsertModel = {
  name: string;
  /**
   * MDI camel case icon name for the workspace that will be shown near the workspace name.
   * example: "AccountCancel", "BriefcaseOutline", "CalendarQuestion"
   * Should ideally be specified when an existing icon gives a good visual description of the workspace.
   */
  icon?: string;
  layout: LayoutGroup;
  windows: WindowInsertModel[];
};
