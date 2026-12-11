import { mdiClose, mdiPencil, mdiResize } from "@mdi/js";
import { useMemoDeep } from "prostgles-client";
import { type AnyObject, type ValidatedColumnInfo } from "prostgles-types";
import React, { useMemo, useState } from "react";
import Btn from "@components/Btn";
import { FlexCol } from "@components/Flex";
import { SmartForm } from "../SmartForm/SmartForm";
import type { SmartCardProps } from "./SmartCard";
import { t } from "../../i18n/i18nUtils";

export const SmartCardActions = <T extends AnyObject>(
  props: SmartCardProps<T> & {
    defaultData: AnyObject;
    cardColumns: ValidatedColumnInfo[];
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
    cardColumns,
    inline,
  } = props;
  const [editMode, setEditMode] = useState(false);

  const resolvedRowFilter = useMemo(() => {
    if (rowFilter) return rowFilter;
    const hasPkeys = cardColumns.some((c) => c.is_pkey);
    const pkeyCols = cardColumns.filter(
      (c) =>
        (hasPkeys ? c.is_pkey : c.references?.length) && defaultData[c.name],
    );
    if (pkeyCols.some((c) => defaultData[c.name])) {
      return pkeyCols.map((c) => ({
        fieldName: c.name,
        value: defaultData[c.name],
      }));
    }
    return rowFilter;
  }, [cardColumns, defaultData, rowFilter]);
  const localRowFilter = useMemoDeep(
    () => resolvedRowFilter,
    [resolvedRowFilter],
  );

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
    allowedActions.update || allowedActions.delete || allowedActions.view;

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
            setEditMode(true);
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
      {editMode && typeof tableName === "string" && (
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
          onClose={() => {
            setEditMode(false);
          }}
        />
      )}
    </FlexCol>
  );
};
