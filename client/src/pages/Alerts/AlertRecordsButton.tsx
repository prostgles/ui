import { alertRecordsSchema, getAlertKeyColumns } from "@common/alertRecords";
import type { DBSSchema } from "@common/publishUtils";
import Btn from "@components/Btn";
import Popup from "@components/Popup/Popup";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import { mdiTableEye } from "@mdi/js";
import { getJSONBSchemaValidationError, getKeys } from "prostgles-types";
import React from "react";
import type { DBSchemaTableWJoins } from "../../dashboard/Dashboard/dashboardUtils";
import {
  SmartCardList,
  type SmartCardListProps,
} from "../../dashboard/SmartCardList/SmartCardList";
import { useSmartCardListPopup } from "../../dashboard/SmartCardList/useSmartCardListPopup";
import { usePrgl } from "../ProjectConnection/PrglContextProvider";

export const AlertRecordsButton = ({
  notification,
  onOpen,
}: {
  notification: Pick<DBSSchema["alerts"], "connection_id" | "data">;
  onOpen?: VoidFunction;
}) => {
  const prgl = usePrgl();
  const openRowPopup = useOpenRowPopup();
  if (notification.connection_id !== prgl.connectionId || !notification.data) {
    return null;
  }
  const { data } = getJSONBSchemaValidationError(
    alertRecordsSchema,
    notification.data,
  );
  if (data && "recordLimit" in data) {
    return (
      <span className="text-1 font-14">
        View records is available for alerts with up to{" "}
        {data.recordLimit.toLocaleString()} matches.
      </span>
    );
  }
  const table = prgl.tables.find(({ name }) => name === data?.table);
  if (!data?.keys.length || !table || !prgl.db[table.name]?.find) {
    return null;
  }
  const columns = getAlertKeyColumns(table);
  if (
    !columns ||
    !data.keys.every(
      (key) =>
        getKeys(key).length === columns.length &&
        columns.every((name) => Object.hasOwn(key, name)),
    )
  ) {
    return null;
  }
  const [column] = columns;
  const filter =
    column && columns.length === 1 ?
      { [column]: { $in: data.keys.map((key) => key[column]) } }
    : { $or: data.keys };

  return (
    <Btn
      variant="faded"
      color="action"
      iconPath={mdiTableEye}
      onClick={(event) => {
        event.stopPropagation();
        /* Keep the list open independently of the temporary banner. */
        openRowPopup((onClose) => (
          <AlertRecordsPopup table={table} filter={filter} onClose={onClose} />
        ));
        onOpen?.();
      }}
    >
      View records
    </Btn>
  );
};

const AlertRecordsPopup = ({
  table,
  filter,
  onClose,
}: {
  table: DBSchemaTableWJoins;
  filter: NonNullable<SmartCardListProps["filter"]>;
  onClose: VoidFunction;
}) => {
  const prgl = usePrgl();
  const { popupProps, listProps } = useSmartCardListPopup(table);
  return (
    <Popup
      {...popupProps}
      contentStyle={{ width: "min(680px, 90vw)", maxHeight: "75vh" }}
      onClose={onClose}
    >
      <SmartCardList
        {...prgl}
        tableName={table.name}
        filter={filter}
        {...listProps}
        noDataComponent={<div className="p-1">No records available</div>}
      />
    </Popup>
  );
};
