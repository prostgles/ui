import { mdiClose, mdiPencil, mdiResize } from "@mdi/js";
import React, { useMemo } from "react";
import Btn from "@components/Btn";
import { FlexCol } from "@components/Flex";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { SmartForm } from "../SmartForm/SmartForm";
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import type { SmartCardProps } from "./SmartCard";
import { t } from "../../i18n/i18nUtils";

export const SmartCardActions = <T extends Record<string, unknown>>(
  props: SmartCardProps<T> & {
    table: DBSchemaTableWJoins | undefined;
    inline: boolean;
  },
) => {
  const {
    getActions,
    onClose,
    tableName,
    db,
    tables,
    onChange,
    showViewEditBtn,
    methods,
    smartFormProps,
    enableInsert,
    defaultData,
    rowFilter,
    table,
    inline,
  } = props;
  const openRowPopup = useOpenRowPopup();

  const localRowFilter = useMemo(() => {
    if (rowFilter || !table) {
      return rowFilter;
    }
    const identityColumns = getTableRowIdentityColumns(
      table,
      undefined,
      defaultData,
    );
    if (!identityColumns.length) {
      return;
    }
    return identityColumns.map(({ name }) => ({
      fieldName: name,
      value: defaultData[name],
    }));
  }, [table, defaultData, rowFilter]);

  const tableHandler =
    typeof tableName === "string" ? db[tableName] : undefined;
  const allowedActions = {
    view: showViewEditBtn && Boolean(tableHandler?.find && localRowFilter),
    delete: showViewEditBtn && Boolean(tableHandler?.delete && localRowFilter),
    update:
      showViewEditBtn &&
      (Boolean(onChange) || Boolean(tableHandler?.update && localRowFilter)),
    insert: Boolean(tableHandler?.insert),
  };

  const showViewEditRow =
    typeof tableName === "string" &&
    (allowedActions.update || allowedActions.delete || allowedActions.view);

  const extraActions = getActions?.(defaultData);
  if (!showViewEditRow && !extraActions && !onClose) {
    return null;
  }

  return (
    <FlexCol
      className={inline ? "flex-row f-0 gap-0" : "show-on-parent-hover rounded"}
      style={
        inline ? undefined : (
          {
            position: "absolute",
            right: 0,
            top: 0,
            backdropFilter: "blur(4px)",
          }
        )
      }
    >
      {showViewEditRow && (
        <Btn
          className="f-0 "
          data-command="SmartCard.viewEditRow"
          variant="icon"
          iconPath={
            allowedActions.update || allowedActions.delete ?
              mdiPencil
            : mdiResize
          }
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openRowPopup((closeEditor) => (
              <SmartForm
                db={db}
                sql={props.sql}
                tables={tables}
                methods={methods}
                asPopup={true}
                tableName={tableName}
                onChange={onChange}
                rowFilter={localRowFilter}
                confirmUpdates={true}
                enableInsert={enableInsert}
                {...smartFormProps}
                onClose={closeEditor}
              />
            ));
          }}
        />
      )}
      {extraActions}
      {onClose && (
        <Btn
          data-command="Popup.close"
          data-close-popup={true}
          variant="icon"
          iconPath={mdiClose}
          onClick={onClose}
          title={t.common.Close}
        />
      )}
    </FlexCol>
  );
};
