import ErrorComponent from "@components/ErrorComponent";
import { FlexCol } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import Loading from "@components/Loader/Loading";
import { usePromise } from "prostgles-client";
import { isDefined, isObject } from "prostgles-types";
import React, { useMemo } from "react";
import { SmartCardList } from "../../SmartCardList/SmartCardList";
import { SmartCardListJoinedNewRecords } from "../../SmartCardList/SmartCardListJoinedNewRecords";
import { NewRowDataHandler } from "../SmartFormNewRowDataHandler";
import type { JoinedRecordsProps } from "./JoinedRecords";
import type { JoinedRecordSection } from "./useJoinedRecordsSections";
import { getTableCardFieldConfigs } from "../SmartFormField/getTableCardFieldConfigs";
import { JoinedRecordsAddRow } from "./JoinedRecordsAddRow";

export const JoinedRecordsSection = ({
  section,
  descendants,
  isInsert,
  ...props
}: JoinedRecordsProps & {
  section: JoinedRecordSection;
  isInsert: boolean;
  descendants: JoinedRecordsProps["tables"];
}) => {
  return (
    <FlexCol data-command="JoinedRecords.Section">
      <ErrorComponent
        error={section.error}
        variant="outlined"
        className=" f-1"
      />
      <JoinedRecordsSectionCardList
        {...props}
        section={section}
        descendants={descendants}
        isInsert={isInsert}
      />
    </FlexCol>
  );
};

const JoinedRecordsSectionCardList = (
  props: JoinedRecordsProps & {
    section: JoinedRecordSection;
    isInsert: boolean;
    descendants: JoinedRecordsProps["tables"];
  },
) => {
  const {
    db,
    tables,
    methods,
    newRowData,
    onSuccess,
    section: s,
    isInsert,
    descendants,
    newRowDataHandler,
    tablesToShow,
    sql,
  } = props;

  const descendantInsertTables = useMemo(
    () => descendants.filter((t) => db[t.name]?.insert).map((t) => t.name),
    [db, descendants],
  );

  const nestedInsertData = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(newRowData ?? {})
          .map(([k, d]) =>
            d.type === "nested-table" ?
              [
                k,
                d.value.map((_v) =>
                  _v instanceof NewRowDataHandler ? _v.getRow() : _v,
                ),
              ]
            : undefined,
          )
          .filter(isDefined),
      ),
    [newRowData],
  );

  const fieldConfigs = usePromise(async () => {
    const tableOptions = tablesToShow?.[s.tableName];
    if (isObject(tableOptions) && tableOptions.fieldConfigs) {
      return tableOptions.fieldConfigs;
    }
    return getTableCardFieldConfigs({ table: s.table, tables, db, methods });
  }, [s.table, s.tableName, tablesToShow, tables, db, methods]);

  const noDataComponent = (
    <InfoRow
      className="mx-1 mb-1 ai-center"
      color="info"
      variant="filled"
      contentClassname="flex-row gap-1 ai-center"
    >
      <div>No records</div>
      {newRowDataHandler && (
        <JoinedRecordsAddRow
          {...props}
          btnProps={{
            size: "small",
            variant: "filled",
            children: "Add",
            "data-command": "JoinedRecords.AddRowNoRecords",
          }}
          section={s}
          newRowDataHandler={newRowDataHandler}
        />
      )}
    </InfoRow>
  );

  if (isInsert) {
    if (!descendantInsertTables.includes(s.tableName)) {
      return null;
    }
    return (
      <SmartCardListJoinedNewRecords
        key={s.path.join(".")}
        db={db}
        sql={sql}
        methods={methods}
        table={s.table}
        tables={tables}
        excludeNulls={true}
        onSuccess={onSuccess}
        data={nestedInsertData?.[s.tableName] ?? []}
        onChange={(newData) => {
          newRowDataHandler?.setNestedTable(s.tableName, newData);
        }}
        noDataComponent={noDataComponent}
        noDataComponentMode="hide-all"
      />
    );
  }

  if (!fieldConfigs) return <Loading />;

  return (
    <SmartCardList
      key={s.path.join(".")}
      db={db}
      sql={sql}
      tables={tables}
      methods={methods}
      tableName={s.tableName}
      filter={s.joinFilter}
      onSuccess={onSuccess}
      realtime={true}
      excludeNulls={true}
      showTopBar={false}
      noDataComponent={noDataComponent}
      noDataComponentMode="hide-all"
      fieldConfigs={fieldConfigs}
    />
  );
};
