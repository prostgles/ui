import { tableMightBeUndefinedDueToAccessControl } from "@common/utils";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import PopupMenu from "@components/PopupMenu";
import { SegmentedToggle } from "@components/SegmentedToggle";
import { mdiBellBadgeOutline, mdiBellOutline } from "@mdi/js";
import { useFetch } from "prostgles-client";
import React, { useCallback, useMemo, useState } from "react";
import { useSmartCardListPopup } from "../dashboard/SmartCardList/useSmartCardListPopup";
import { useSubscribeOrFind } from "../hooks/useSubscribeOrFind";
import { useAlertBanners } from "./Alerts/useAlertBanners";
import { AlertNotifications } from "./Alerts/AlertNotifications";
import { ManagedAlerts } from "./Alerts/ManagedAlerts";
import { usePrgl } from "./ProjectConnection/PrglContextProvider";
import { USER_TYPES } from "@common/authTypesAndConstants";

export const Alerts = () => {
  const { connectionId, dbs, db, tables, user } = usePrgl();
  const [section, setSection] = useState<string>();
  const { popupProps, listProps } = useSmartCardListPopup({
    label: "Alerts",
    icon: undefined,
  });
  const { headerTargets } = listProps;
  const userId = user?.id;
  const alerts = tableMightBeUndefinedDueToAccessControl(dbs.alerts);
  const subscribe = alerts?.subscribe;
  const filters = useMemo(() => {
    const connectionFilter = {
      $and: [
        { user_id: { $in: [userId, null] } },
        {
          $or: [
            { connection_id: { $in: [connectionId, null] } },
            {
              $existsJoined: {
                "database_configs.connections": { id: connectionId },
              },
            },
          ],
        },
      ],
    };
    return {
      connectionFilter,
      unread: {
        $and: [
          ...connectionFilter.$and,
          { $notExistsJoined: { alert_viewed_by: { user_id: userId } } },
        ],
      },
      read: {
        $and: [
          ...connectionFilter.$and,
          { $existsJoined: { alert_viewed_by: { user_id: userId } } },
        ],
      },
    };
  }, [connectionId, userId]);
  const skip = !subscribe || !userId;
  /* Include read alerts in the starting ID so marking them unread can't replay them. */
  const getLatestId = useCallback(async () => {
    const latest = await dbs.alerts.findOne(filters.connectionFilter, {
      select: { id: 1 },
      orderBy: { id: -1 },
    });
    return BigInt(latest?.id ?? 0);
  }, [dbs, filters]);
  const initialId = useFetch(getLatestId, [], { skip });
  const { data: unread, error } = useSubscribeOrFind(
    alerts,
    filters.unread,
    {
      select: { id: 1, severity: 1, delivery_id: 1 },
      orderBy: { id: 1 },
      limit: null,
    },
    { skip },
  );
  const { banner, dismissBanners } = useAlertBanners(unread, initialId.data);
  const rules = tables.find(
    (table) => table.managedTableType === "alerts" && db[table.name]?.find,
  );
  const deliveries = tables.find(
    (table) =>
      table.managedTableType === "alert-deliveries" && db[table.name]?.find,
  );
  if (
    !userId ||
    (!subscribe && !rules && !deliveries) ||
    user.type === USER_TYPES.PUBLIC
  ) {
    return null;
  }
  const sections: Record<string, { label: string; content: React.ReactNode }> =
    {
      ...(subscribe && {
        notifications: {
          label: "Notifications",
          content: (
            <AlertNotifications
              filters={filters}
              headerTargets={headerTargets}
            />
          ),
        },
      }),
      ...(rules && {
        rules: {
          label: "Rules",
          content: (
            <ManagedAlerts table={rules} headerTargets={headerTargets} />
          ),
        },
      }),
      ...(deliveries && {
        deliveries: {
          label: "Delivery history",
          content: (
            <ManagedAlerts table={deliveries} headerTargets={headerTargets} />
          ),
        },
      }),
    };
  const [defaultSection] = Object.keys(sections);
  const activeSection = section && sections[section] ? section : defaultSection;
  const color =
    unread?.some((notification) => notification.severity === "error") ? "danger"
    : unread?.some((notification) => notification.severity === "warning") ?
      "warn"
    : "action";

  const menu = (
    <PopupMenu
      key={connectionId}
      data-command="Alerts"
      {...popupProps}
      headerLeftContent={
        Object.keys(sections).length > 1 && (
          <SegmentedToggle
            value={activeSection}
            onChange={setSection}
            options={Object.fromEntries(
              Object.entries(sections).map(([key, { label }]) => [
                key,
                { title: label, children: label, iconPath: "" },
              ]),
            )}
          />
        )
      }
      button={
        <Btn
          title="Alerts"
          aria-label="Alerts"
          onClick={dismissBanners}
          variant="faded"
          color={color}
          iconPath={unread?.length ? mdiBellBadgeOutline : mdiBellOutline}
        >
          {unread?.length || undefined}
        </Btn>
      }
      positioning="beneath-center"
      onClickClose={false}
      contentStyle={{ width: "min(900px, 90vw)", maxHeight: "75vh" }}
    >
      <ErrorComponent error={error ?? initialId.error} />
      {activeSection && sections[activeSection]?.content}
    </PopupMenu>
  );
  return (
    <>
      {menu}
      {banner}
    </>
  );
};
