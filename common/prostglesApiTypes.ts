/**
 * Generated file. Do not edit.
 */
export const prostglesApiTypes = `/**
 * Data fetching and manipulation methods for interacting with the database
 */
/**
 * List of fields to include or exclude
 */
export type FieldFilter<T extends AnyObject = AnyObject> = SelectTyped<T>;
export type AscOrDesc = 1 | -1 | boolean;
export type OrderByDetailed<T> = {
    key: keyof T;
    asc?: AscOrDesc | null;
    nulls?: "last" | "first" | null;
    nullEmpty?: boolean | null;
};
/**
 * \`{ product_name: -1 }\` -> SORT BY product_name DESC
 * [{ field_name: (1 | -1 | boolean) }]
 * true | 1 -> ascending
 * false | -1 -> descending
 * Array order is maintained
 * if nullEmpty is true then empty text will be replaced to null (so nulls sorting takes effect on it)
 */
export type OrderByTyped<T extends AnyObject> = {
    [K in keyof Partial<T>]: AscOrDesc;
} | {
    [K in keyof Partial<T>]: AscOrDesc;
}[] | OrderByDetailed<T> | OrderByDetailed<T>[] | Array<keyof T> | keyof T;
export type OrderBy<T extends AnyObject | void = void> = T extends AnyObject ? OrderByTyped<T> : OrderByTyped<AnyObject>;
export type CommonSelect = "*" | "" | {
    "*": 1;
};
export type SelectTyped<T extends AnyObject> = {
    [K in keyof Partial<T>]: 1 | true;
} | {
    [K in keyof Partial<T>]: 0 | false;
} | (keyof T)[] | CommonSelect;
export declare const JOIN_KEYS: readonly ["$innerJoin", "$leftJoin"];
export declare const JOIN_PARAMS: ["select", "filter", "offset", "limit", "orderBy", "having"];
export type JoinCondition = {
    column: string;
    rootColumn: string;
} | ComplexFilter;
export type JoinPath = {
    table: string;
    /**
     * {
     *    leftColumn: "rightColumn"
     * }
     * A string selects a named, server-defined computed join.
     */
    on?: Record<string, string>[] | string;
    /** Parameters validated against the server-defined computed join schema. */
    params?: Record<string, unknown>;
    /** Reverse a computed self-join; omitted for the declared direction. */
    reversed?: boolean;
};
/** Published direct relationships. SQL implementations remain on the server. */
export type ClientJoin = {
    tables: [string, string];
} & ({
    on: Record<string, string>[];
    supportsMultiHop: boolean;
    paramsSchema?: never;
} | {
    on: string;
    supportsMultiHop: boolean;
    paramsSchema?: JSONB.ObjectType["type"];
});
/**
 * Can be either the target table name, or the sequence of tables to join through with the target table at the end.
 */
export type RawJoinPath = string | (JoinPath | string)[];
export type DetailedJoinSelect = Partial<Record<(typeof JOIN_KEYS)[number], RawJoinPath>> & {
    select: Select;
    filter?: FullFilter<void, void>;
    having?: FullFilter<void, void>;
    offset?: number;
    limit?: number;
    orderBy?: OrderBy;
};
export type SimpleJoinSelect = "*"
/** Aliased Shorthand join: table_name: { ...select } */
 | {
    [key: string]: InclusiveSelect;
} | Record<string, 0 | false>;
export type JoinSelect = SimpleJoinSelect | DetailedJoinSelect;
/**
 * Functions that take one column argument can be applied to the selected field by specifying the function name.
 * Example: { field: { funcName: ["field"] } }
 * Can be written as { field: "funcName" } if the field is the same as the argument
 */
type FunctionShorthand = FunctionName;
/**
 * Common functions:
 *  - Aggregation functions: $count, $sum, $avg, $min, $max
 *  - String functions: $upper, $lower
 *  - Date functions: $age, $date_part
 *  - JSON functions: $merge
 * Aggregate functions also accept $filter and $orderBy options.
 */
type FunctionFull<T extends AnyObject = AnyObject> = {
    [Name in FunctionName]: {
        [K in Name]: any[] | readonly any[];
    };
}[FunctionName] & {
    $filter?: FullFilter<void, void>;
    $orderBy?: OrderBy<T>;
};
export type CaseSelect = {
    $case: readonly (readonly [condition: AnyObject, result: unknown])[];
    $else?: unknown;
};
type FunctionSelect = FunctionShorthand | FunctionFull | CaseSelect;
type InclusiveSelect = true | 1 | FunctionSelect | JoinSelect;
type TypedShorthandJoinSelect<T extends AnyObject, S extends DBSchema> = "*" | Record<string, DetailedJoinSelect> | ({
    [K in keyof T]?: 0 | false | 1 | true | FunctionSelect;
} & SchemaJoinSelect<T, S>);
type SchemaJoinSelect<T extends AnyObject, S extends DBSchema | void> = S extends DBSchema ? string extends keyof S ? {} : {
    [K in keyof S]?: K extends keyof T ? InclusiveSelect : TypedShorthandJoinSelect<S[K]["columns"], S> | FunctionFull | CaseSelect | DetailedJoinSelect;
} : {};
export declare const ROW_ACTIONS_COLUMN = "$prostgles_actions";
type RowActionsColumn = {
    [ROW_ACTIONS_COLUMN]: string[];
};
type SelectWithFunctions<T extends AnyObject = AnyObject, IsTyped = false, S extends DBSchema | void = void> = (IsTyped extends true ? {
    [K in keyof T]?: InclusiveSelect;
} & SchemaJoinSelect<T, S> & Record<string, FunctionFull | CaseSelect | JoinSelect> : Record<string, InclusiveSelect>) | {
    [K in keyof T]?: true | 1 | FunctionShorthand;
} | {
    [K in keyof T]?: 0 | false;
} | CommonSelect | (keyof T)[];
/** S param is needed to ensure the non typed select works fine */
export type Select<T extends AnyObject | void = void, S extends DBSchema | void = void> = {
    t: T;
    s: S;
} extends {
    t: AnyObject;
    s: DBSchema;
} ? SelectWithFunctions<T & {
    $rowhash: string;
} & RowActionsColumn, true, S> : SelectWithFunctions<AnyObject & {
    $rowhash: string;
} & RowActionsColumn, false>;
export type SelectBasic = {
    [key: string]: any;
} | {} | undefined | "" | "*";
/**
 * Will return the first row as an object. Will throw an error if more than a row is returned. Use limit: 1 to avoid error.
 */
type ReturnTypeRow = "row";
type CommonSelectParams = {
    /**
     * Max number of rows to return. Defaults to 1000
     * - On client publish rules can affect this behaviour: cannot request more than the maxLimit (if present)
     */
    limit?: number | null;
    /**
     * Number of rows to skip
     */
    offset?: number;
    /**
     * Will group by all non aggregated fields specified in select (or all fields by default)
     */
    groupBy?: boolean;
    /**
     * Result data structure/type:
     * - **row**: the first row as an object
     * - **value**: the first value from of first field
     * - **values**: array of values from the selected field
     * - **statement**: sql statement
     * - **statement-no-rls**: sql statement without row level security
     * - **statement-where**: sql statement where condition
     */
    returnType?: ReturnTypeRow
    /**
     * Will return the first value from the selected field
     */
     | "value"
    /**
     * Will return an array of values from the selected field. Similar to array_agg(field).
     */
     | "values"
    /**
     * Will return the sql statement. Requires publishRawSQL privileges if called by client
     */
     | "statement"
    /**
     * Will return the sql statement excluding the user header. Requires publishRawSQL privileges if called by client
     */
     | "statement-no-rls"
    /**
     * Will return the sql statement where condition. Requires publishRawSQL privileges if called by client
     */
     | "statement-where";
};
export type SelectParams<T extends AnyObject | void = void, S extends DBSchema | void = void> = CommonSelectParams & {
    /**
     * Fields/expressions/linked data to select
     * - \`"*"\` or undefined will return all fields
     * - \`{ field: 0 }\` - all fields except the specified field will be selected. Cannot be combined with inclusive selects (1, true, function or join selects)
     * - \`{ field: 1 }\` - only the specified field will be selected
     * - \`{ field: { $funcName: [...args] } }\` - the field will be selected with the specified function applied
     * - \`{ field: 1, referencedTable: "*" }\` - field together with all fields from referencedTable will be returned (as an array). The referencedTable must have a reference to the current table through foreign keys for this to work
     * - \`{ linkedData: { $leftJoin: ["lookupTable", "targetTable"], select: { field: 1 } } }\` - linkedData will contain the linked/joined records from referencedTable as an array of objects.
     */
    select?: Select<T, S>;
    /**
     * Order by options
     * - Order is maintained in arrays
     * - \`[{ key: "field", asc: true, nulls: "last" }]\`
     */
    orderBy?: OrderBy<S extends DBSchema ? T : void>;
    /**
     * Filter applied after any aggregations (group by)
     */
    having?: FullFilter<T, S>;
    abortSignal?: AbortSignal;
};
type SubscribeActions = "insert" | "delete" | "update";
export type SubscribeOptions = {
    /**
     * If true then the first value will not be emitted
     * */
    skipFirst?: boolean;
    /**
     * Controls which actions will trigger the subscription.
     * If not provided then all actions will be triggered
     */
    actions?: Partial<Record<SubscribeActions, true> | Record<SubscribeActions, false>>;
    /**
     * If true then the subscription will be triggered without first checking if selected column values have changed
     * @default false
     */
    skipChangedColumnsCheck?: boolean;
    /**
     * If provided then the subscription will be throttled to the provided number of milliseconds
     */
    throttle?: number;
    throttleOpts?: {
        /**
         * False by default.
         * If true then the first value will be emitted at the end of the interval. Instant otherwise
         * */
        skipFirst?: boolean;
    };
};
export type SubscribeParams<T extends AnyObject | void = void, S extends DBSchema | void = void> = SelectParams<T, S> & SubscribeOptions;
export declare const insertOnConflictSchema: {
    readonly optional: true;
    readonly oneOf: readonly [{
        readonly enum: readonly ["DoNothing", "DoUpdate"];
    }, {
        readonly type: {
            readonly action: {
                readonly enum: readonly ["DoNothing"];
            };
            readonly conflictColumns: "string[]";
        };
    }, {
        readonly type: {
            readonly action: {
                readonly enum: readonly ["DoUpdate"];
            };
            readonly conflictColumns: "string[]";
            readonly missingColumns: {
                readonly enum: readonly ["useInsertDefault"];
                readonly optional: true;
            };
        };
    }];
};
export type InsertParams<T extends AnyObject | void = void, S extends DBSchema | void = void> = {
    /**
     * If defined will returns the specified fields of the updated record(s)
     */
    returning?: Select<T, S>;
    /**
     * By default the insert may fail due to a unique/exclusion constraint violation error. To control this:
     * - DoNothing: will ignore the error and do nothing
     * - DoUpdate: updates the supplied non-conflict columns. By default all rows in one SQL INSERT must update the same columns.
     *   With \`missingColumns: "useInsertDefault"\`, an omitted or undefined column takes its insert default
     *   if another row supplies it. Explicit null writes SQL NULL. Columns watched or granted by beforeEach
     *   hooks must be supplied consistently. Batches containing nested inserts issue a separate INSERT per root row.
     */
    onConflict?: JSONB.GetType<typeof insertOnConflictSchema>;
    /**
     * Used for sync.
     * If true then only valid and allowed fields will be inserted
     */
    removeDisallowedFields?: boolean;
} & Pick<CommonSelectParams, "returnType">;
type CollapseNumberIfStringPresent<T> = [
    Extract<T, string>
] extends [never] ? T : Exclude<T, number>;
/**
 * Numeric columns that serialize to strings keep the numeric type as well to allow:
 * - inserting numeric values as either numbers or strings
 * - reading numeric values as strings
 */
export type NormalizedRow<T extends Record<string, unknown>> = Required<{
    [K in keyof T]: CollapseNumberIfStringPresent<T[K]>;
}>;
export type DBSchemaNormalized<S extends DBSchema> = {
    [K in keyof S]: NormalizedRow<S[K]["columns"]>;
};
type JoinTarget<P> = P extends string ? P : P extends readonly [...unknown[], infer Last] ? Last extends string ? Last : Last extends {
    table: infer T;
} ? T : never : never;
type ExplicitJoinResult<J, S extends DBSchema | void, P> = [
    JoinTarget<P>
] extends [never] ? any[] : S extends DBSchema ? JoinTarget<P> extends infer T extends keyof S ? J extends {
    select: infer Sel extends Select;
} ? SelectDataType<S, {
    select: Sel;
}, S[T]["columns"]>[] : any[] : any[] : any[];
type ShorthandJoinResult<J, S extends DBSchema | void, TableName extends PropertyKey> = S extends DBSchema ? TableName extends keyof S ? J extends "*" | Record<string, any> ? SelectDataType<S, {
    select: J;
}, S[TableName]["columns"]>[] : any[] : any[] : any[];
/** ParseSelect must check joins first because FunctionFull structurally matches objects without \`$\` keys. */
export type SelectFunction = FunctionFull | CaseSelect;
type CaseResult<F> = F extends ({
    $case: readonly (readonly [unknown, infer Result])[];
}) ? Result | (F extends {
    $else: infer ElseResult;
} ? ElseResult : null) : never;
type ParseSelect<Select extends SelectParams<TD>["select"], TD extends AnyObject, S extends DBSchema | void> = (Select extends {
    "*": 1;
} ? NormalizedRow<TD> : {}) & {
    [Key in keyof Omit<Select, "*"> & string]: Select[Key] extends 1 | true ? Key extends keyof RowActionsColumn ? RowActionsColumn[Key] : NormalizedRow<TD>[Key] : Select[Key] extends CaseSelect ? CaseResult<Select[Key]> : Select[Key] extends ({
        $leftJoin: infer P extends RawJoinPath;
        select: unknown;
    }) ? ExplicitJoinResult<Select[Key], S, P> : Select[Key] extends ({
        $innerJoin: infer P extends RawJoinPath;
        select: unknown;
    }) ? ExplicitJoinResult<Select[Key], S, P> : Select[Key] extends JoinSelect ? ShorthandJoinResult<Select[Key], S, Key> : Select[Key] extends SelectFunction | FunctionShorthand ? GetFunctionReturnType<Select[Key], TD, Key> : any;
};
type SelectDataType<S extends DBSchema | void, O, TD extends AnyObject> = O extends {
    returnType: "value";
} ? any : O extends {
    returnType: "values";
    select: Record<string, 1>;
} ? ValueOf<Pick<NormalizedRow<TD> & RowActionsColumn, keyof O["select"]>> : O extends {
    returnType: "values";
} ? any : O extends {
    select: "*";
} ? NormalizedRow<TD> : O extends {
    select: "";
} ? Record<string, never> : O extends {
    select: readonly (keyof TD | keyof RowActionsColumn)[];
} ? TD extends unknown ? Pick<NormalizedRow<TD> & RowActionsColumn, O["select"][number]> : never : O extends {
    select: Record<string, 0 | false>;
} ? TD extends unknown ? Omit<NormalizedRow<TD>, keyof O["select"]> : never : O extends {
    select: Record<string, any>;
} ? TD extends unknown ? ParseSelect<O["select"], NormalizedRow<TD>, S> : never : NormalizedRow<TD>;
export type SelectReturnType<S extends DBSchema | void, O extends SelectParams<TD, S>, TD extends AnyObject, isMulti extends boolean> = O extends {
    returnType: "statement";
} ? string : isMulti extends true ? SelectDataType<S, O, TD>[] : SelectDataType<S, O, TD>;
export type UpdateParams<T extends AnyObject | void = void, S extends DBSchema | void = void> = {
    /**
     * If defined will returns the specified fields of the updated record(s)
     */
    returning?: Select<T, S>;
    /**
     * Used for sync.
     * If true then only valid and allowed fields will be updated
     */
    removeDisallowedFields?: boolean;
    /**
     * true by default.
     * When set to false the update will throw an error if more than one row is updated (but the update will commit).
     * */
    multi?: boolean;
} & Pick<CommonSelectParams, "returnType">;
type GetReturningReturnType<O extends UpdateParams<TD, S>, TD extends AnyObject, S extends DBSchema | void = void> = O extends {
    returning: "*";
} ? NormalizedRow<TD> : O extends {
    returning: "";
} ? Record<string, never> : O extends {
    returning: Record<string, 1>;
} ? TD extends unknown ? Pick<NormalizedRow<TD>, keyof O["returning"]> : never : O extends {
    returning: Record<string, 0>;
} ? TD extends unknown ? Omit<NormalizedRow<TD>, keyof O["returning"]> : never : void;
/**
 *
 * Nothing is returned by default.
 * \`returning\` must be specified to return the updated records.
 */
export type UpdateReturnType<O extends UpdateParams<TD, S>, TD extends AnyObject, S extends DBSchema | void = void> = O extends {
    multi: false;
} ? GetReturningReturnType<O, TD, S> : GetReturningReturnType<O, TD, S>[];
/**
 * Nothing is returned by default.
 * \`returning\` must be specified to return the updated records.
 * If an array of records is inserted then an array of records will be returned
 * otherwise a single record will be returned.
 */
export type InsertReturnType<Data extends AnyObject, O extends UpdateParams<TD, S>, TD extends AnyObject, S extends DBSchema | void = void> = Data extends any[] | readonly any[] ? GetReturningReturnType<O, TD, S>[] : GetReturningReturnType<O, TD, S>;
export type SubscriptionHandler = {
    unsubscribe: () => Promise<void>;
    filter: FullFilter<void, void> | {};
};
/**
 * Callback fired once after subscribing and then every time the data matching the filter changes
 */
type SubscribeCallback<ItemsDataType> = (items: ItemsDataType, 
/**
 * Error due to schema changes or other post subscribe issues
 * Column or filter issues are thrown during the subscribe call
 */
error?: unknown) => void | Promise<void>;
/**
 * Callback fired once after subscribing and then every time the data matching the filter changes
 */
type SubscribeOneCallback<ItemDataType> = (item: ItemDataType) => void | Promise<void>;
export type AllowedTSType = string | number | boolean | Date | unknown;
export type CastFromTSToPG<T extends AllowedTSType> = T extends number ? T | string : T extends string ? T | number | Date : T extends boolean ? T | string : T extends Date ? T | string : T;
export type UpsertDataToPGCast<TD extends AnyObject> = {
    [K in keyof TD]: CastFromTSToPG<TD[K]> | JSONMerge<TD[K]>;
};
type JSONMerge<T> = T extends Record<string, unknown> ? Record<"$merge", unknown[]> : never;
export type PartialLax<T = AnyObject> = Partial<T>;
type UpsertDataToPGCastLax<T extends AnyObject> = {
    [K in keyof T]?: CastFromTSToPG<T[K]> | JSONMerge<T[K]>;
};
export type DeleteParams<T extends AnyObject | void = void, S extends DBSchema | void = void> = {
    returning?: Select<T, S>;
} & Pick<CommonSelectParams, "returnType">;
/**
 * TODO: pick only joined tables from schema AND exclude parent fkey columns from the nested data
 */
export type InsertDataWithNested<TD extends AnyObject, S extends DBSchema | void, TName extends PropertyKey = never> = InsertColumnsWithReferences<GetInsertColumns<TD, S, TName>, S, TName> & (S extends DBSchema ? string extends keyof S ? {} : {
    [TableName in keyof S]?: Partial<InsertDataWithNested<S[TableName]["columns"], S, TableName>>[];
} : {});
type GetInsertColumns<TD extends AnyObject, S, TName extends PropertyKey> = [
    TName
] extends [never] ? TD : S extends (Record<TName, {
    insertColumns: infer Columns extends AnyObject;
}>) ? Columns : TD;
type GetUpdateData<TD extends AnyObject, S, TName extends PropertyKey> = S extends Record<TName, {
    updateColumns: infer Columns extends AnyObject;
}> ? UpsertDataToPGCastLax<Columns> : UpsertDataToPGCastLax<TD>;
/**
 * Methods for interacting with a table/view
 * - On client-side some methods are restricted (and undefined) based on publish rules on the server
 */
type TableHandlerBase<
/**
 * TODO: check if: "deriving it directly throughout raised type instantiations from roughly 95.6k to 104k."
 */
TD extends AnyObject, S extends DBSchema | void, TName extends PropertyKey> = {
    /**
     * Retrieves the table/view info
     */
    getInfo(
    /**
     * Language code for i18n data. "en" by default
     */
    lang?: string): Promise<TableInfo>;
    /**
     * Retrieves columns metadata of the table/view
     */
    getColumns(
    /**
     * Language code for i18n data. "en" by default
     */
    lang?: string, params?: GetColumnsParams): Promise<ValidatedColumnInfo[]>;
    /**
     * Retrieves a list of matching records from the view/table
     */
    find<const P extends SelectParams<TD, S>>(
    /**
     * A filter for a table, defined as a MongoDB-like query object.
     * Supported operators:
     * - Comparison: $eq, $ne, $gt, $gte, $lt, $lte
     * - Logical: $and, $or
     * - Evaluation: $like, $ilike
     * - Array: $in, $nin
     * - Joins: $existsJoined: { [tableName]: TableFilter }
     * @example
     * {
          $and: [
            {
              $or: [
                { topic: { $in: ["Prostgles", "Postgres"] } },
                { summary: { $ilike: "%postgres%" } },
                { id: { $gt: 5 } },
              ]
            },
            { summary: { $ne: null } }
          ]
        }
    */
    filter?: FullFilter<TD, S>, 
    /**
     * @example
     * {
     *    select: {
     *      field1: 1,
     *      field2: 1,
     *      referencedTable: "*", // all fields from the referenced table will be included in an array under the "referencedTable" key
     *    },
     *    orderBy: { field1: -1 },
     *    limit: 10,
     * }
     */
    selectParams?: P): Promise<SelectReturnType<S, P, TD, true>>;
    /**
     * Retrieves a record from the view/table
     */
    findOne<const P extends SelectParams<TD, S>>(filter?: FullFilter<TD, S>, selectParams?: P): Promise<undefined | SelectReturnType<S, P, TD, false>>;
    /**
     * Retrieves a list of matching records from the view/table and subscribes to changes
     */
    subscribe<const P extends SubscribeParams<TD, S>>(filter: FullFilter<TD, S>, params: P, onData: SubscribeCallback<SelectReturnType<S, P, TD, true>>): Promise<SubscriptionHandler>;
    /**
     * Retrieves first matching record from the view/table and subscribes to changes
     */
    subscribeOne<const P extends SubscribeParams<TD, S>>(filter: FullFilter<TD, S>, params: P, onData: SubscribeOneCallback<SelectReturnType<S, P, TD, false> | undefined>): Promise<SubscriptionHandler>;
    /**
     * Returns the number of rows that match the filter
     */
    count<P extends SelectParams<TD, S>>(filter?: FullFilter<TD, S>, selectParams?: P): Promise<number>;
    /**
     * Returns result size in bits
     */
    size<P extends SelectParams<TD, S>>(filter?: FullFilter<TD, S>, selectParams?: P): Promise<string>;
    /**
     * Updates a record in the table based on the specified filter criteria
     * - Use { multi: false } to ensure no more than one row is updated
     */
    update<P extends UpdateParams<TD, S>>(filter: FullFilter<TD, S>, newData: GetUpdateData<TD, S, TName>, params?: P): Promise<UpdateReturnType<P, TD, S> | undefined>;
    /**
     * Updates multiple records in the table in a batch operation.
     * - Each item in the \`data\` array contains a filter and the corresponding data to update.
     */
    updateBatch<P extends UpdateParams<TD, S>>(data: [FullFilter<TD, S>, GetUpdateData<TD, S, TName>][], params?: P): Promise<null>;
    /**
     * Inserts a new record into the table.
     */
    insert<P extends InsertParams<TD, S>>(data: InsertDataWithNested<TD, S, TName>, params?: P): Promise<GetReturningReturnType<P, TD, S>>;
    /**
     * Inserts new records into the table.
     */
    insertMany<P extends InsertParams<TD, S>>(data: InsertDataWithNested<TD, S, TName>[], params?: P): Promise<GetReturningReturnType<P, TD, S>[]>;
    /**
     * Inserts or updates a record in the table.
     * - If a record matching the \`filter\` exists, it updates the record.
     * - If no matching record exists, it inserts a new record.
     */
    upsert<P extends UpdateParams<TD, S>>(filter: FullFilter<TD, S>, newData: UpsertDataToPGCastLax<TD>, params?: P): Promise<GetReturningReturnType<P, TD, S>>;
    /**
     * Deletes records from the table based on the specified filter criteria.
     * - If no filter is provided, all records may be deleted (use with caution).
     */
    delete<P extends DeleteParams<TD, S>>(filter?: FullFilter<TD, S>, params?: P): Promise<GetReturningReturnType<P, TD, S>[]>;
};
type TableHandlerData<S, TName> = S extends DBSchema ? TName extends keyof S ? S[TName]["columns"] : never : never;
type TableHandlerSchema<S extends DBSchema> = DBSchema extends S ? void : S;
export type TableHandler<S extends DBSchema = DBSchema, TName extends keyof S = keyof S> = TableHandlerBase<TableHandlerData<S, TName>, TableHandlerSchema<S>, TName>;
export type TableHandlerForColumns<T extends AnyObject = AnyObject> = TableHandler<{
    _: {
        columns: T;
    };
}, "_">;
export type AsyncResult<T> = {
    data?: undefined;
    isLoading: true;
    error?: undefined;
} | {
    data: T;
    isLoading: boolean;
    error?: unknown;
};
export type HookOptions = {
    /**
     * Used to prevent the hook from fetching data
     */
    skip?: boolean;
    /**
     * Used to trigger re-fetching
     */
    deps?: any[];
};
export type TableHandlerClientMethods<T extends AnyObject = AnyObject, S extends DBSchema | void = void> = {
    /**
     * Retrieves rows matching the filter and keeps them in sync
     * - use { handlesOnData: true } to get optimistic updates method: $update
     * - any changes to the row using the $update method will be reflected instantly
     *    to all sync subscribers that were initiated with the same syncOptions
     */
    useSync?: <TD extends T = T, Opts extends SyncOptions = SyncOptions>(basicFilter: EqualityFilter<NoInfer<TD>>, syncOptions: Opts, hookOptions?: HookOptions) => AsyncResult<SyncDataItem<Required<TD>, Opts>[] | undefined>;
    sync?: <TD extends T, Opts extends SyncOptions>(basicFilter: EqualityFilter<TD>, options: Opts, onChange: OnChange<TD, Opts>, onError?: OnErrorHandler) => Promise<SyncHandler<TD>>;
    syncOne?: <TD extends T, Opts extends SyncOneOptions>(basicFilter: EqualityFilter<TD>, options: Opts, onChange: OnChangeOne<TD, Opts>, onError?: OnErrorHandler) => Promise<SingleSyncHandles<TD, Opts["handlesOnData"]>>;
    /**
     * Retrieves the first row matching the filter and keeps it in sync
     * - use { handlesOnData: true } to get optimistic updates method: $update
     * - any changes to the row using the $update method will be reflected instantly
     *    to all sync subscribers that were initiated with the same syncOptions
     */
    useSyncOne?: <TD extends T = T, Opts extends SyncOneOptions = SyncOneOptions>(basicFilter: EqualityFilter<NoInfer<TD>>, syncOptions: Opts, hookOptions?: HookOptions) => AsyncResult<SyncDataItem<Required<TD>, Opts> | undefined>;
    /**
     * Used internally to setup sync
     */
    _sync?: (filter: EqualityFilter<AnyObject> | undefined, selectParams: {
        select: FieldFilter;
    }, triggers: ClientSyncHandles) => Promise<DbTableSync>;
    _syncInfo?: SyncTableInfo;
    /**
     * Retrieves a list of matching records from the view/table and subscribes to changes
     */
    useSubscribe: <SubParams extends SubscribeParams<T, S>>(filter?: FullFilter<T, S>, options?: SubParams, hookOptions?: HookOptions) => AsyncResult<SelectReturnType<S, SubParams, T, true> | undefined>;
    /**
     * Retrieves a matching record from the view/table and subscribes to changes
     */
    useSubscribeOne: <SubParams extends SubscribeParams<T, S>>(filter?: FullFilter<T, S>, options?: SubParams, hookOptions?: HookOptions) => AsyncResult<SelectReturnType<S, SubParams, T, false> | undefined>;
    /**
     * Retrieves a list of matching records from the view/table
     */
    useFind: <P extends SelectParams<T, S>>(filter?: FullFilter<T, S>, selectParams?: P, hookOptions?: HookOptions) => AsyncResult<SelectReturnType<S, P, T, true> | undefined>;
    /**
     * Retrieves first matching record from the view/table
     */
    useFindOne: <P extends SelectParams<T, S>>(filter?: FullFilter<T, S>, selectParams?: P, hookOptions?: HookOptions) => AsyncResult<SelectReturnType<S, P, T, false> | undefined>;
    /**
     * Returns the total number of rows matching the filter
     */
    useCount: <P extends SelectParams<T, S>>(filter?: FullFilter<T, S>, selectParams?: P, hookOptions?: HookOptions) => AsyncResult<number | undefined>;
    /**
     * Returns result size in bits matching the filter and selectParams
     */
    useSize: <P extends SelectParams<T, S>>(filter?: FullFilter<T, S>, selectParams?: P, hookOptions?: HookOptions) => AsyncResult<string | undefined>;
};
export type TableHandlerClient<S extends DBSchema = DBSchema, TName extends keyof S = keyof S> = TableHandler<S, TName> & TableHandlerClientMethods<S[TName]["columns"], DBSchema extends S ? void : S>;
export type TableHandlerClientForColumns<T extends AnyObject = AnyObject> = TableHandlerClient<{
    _: {
        columns: T;
    };
}, "_">;
export type DBHandlerClient<Schema = void> = Schema extends DBSchema ? {
    [tov_name in keyof Schema]: TableHandlerClient<Schema, tov_name> | (Schema[tov_name] extends {
        optional: true;
    } ? undefined : never);
} : Record<string, Partial<TableHandler & TableHandlerClientMethods>>;
export type ClientOnReadyParams<DBSchema = void, FunctionHandler extends ClientFunctionHandler = ClientFunctionHandler, U extends UserLike = UserLike> = {
    /**
     * The database handler object.
     * Only allowed tables and table methods are defined
     */
    db: Partial<DBHandlerClient<DBSchema>>;
    sql: SQLHandler | undefined;
    /**
     * Server-side TS function handlers
     * Only allowed methods are defined
     */
    methods: FunctionHandler | undefined;
    methodSchema: ServerFunctionHandler | undefined;
    /**
     * Table schema with column permission details the client has access to
     */
    tableSchema: DBSchemaTable[] | undefined;
    /** Undefined when connected to a server that does not publish join definitions. */
    joins: ClientSchema["joins"] | undefined;
    auth: AuthHandler<U>;
    isReconnect: boolean;
    socket: Socket;
};
export
`;
