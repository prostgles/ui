import type { DBSSchema } from "@common/publishUtils";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import { mdiBellRingOutline, mdiClose } from "@mdi/js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePrgl } from "../ProjectConnection/PrglContextProvider";
import { AlertRecordsButton } from "./AlertRecordsButton";
import "./AlertBanner.css";

export const useAlertBanners = (
  unread: Pick<DBSSchema["alerts"], "id" | "delivery_id">[] | undefined,
  initialId: bigint | undefined,
) => {
  const latestId = useRef<bigint>();
  const [pending, setPending] = useState<string[]>([]);
  useEffect(() => {
    if (!unread || initialId === undefined) {
      return;
    }
    const previousId = latestId.current ?? initialId;
    const arrived = unread.filter(
      ({ id, delivery_id }) => delivery_id && BigInt(id) > previousId,
    );
    const newest = arrived.at(-1);
    if (newest) {
      latestId.current = BigInt(newest.id);
    }
    const unreadIds = new Set(unread.map(({ id }) => id));
    setPending((queue) => [
      ...queue.filter((id) => unreadIds.has(id)),
      ...arrived.map(({ id }) => id),
    ]);
  }, [initialId, unread]);

  const dismiss = useCallback(() => setPending((queue) => queue.slice(1)), []);
  const [alertId] = pending;
  return {
    banner: alertId && (
      <AlertBanner key={alertId} alertId={alertId} onDismiss={dismiss} />
    ),
    dismissBanners: () => setPending([]),
  };
};

const AlertBanner = ({
  alertId,
  onDismiss,
}: {
  alertId: DBSSchema["alerts"]["id"];
  onDismiss: VoidFunction;
}) => {
  const { dbs } = usePrgl();
  const { data, error, isLoading } = dbs.alerts.useFindOne(
    { id: alertId },
    { select: { title: 1, message: 1, connection_id: 1, data: 1 } },
  );
  useEffect(() => {
    if (isLoading) {
      return;
    }
    const timeout = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timeout);
  }, [isLoading, onDismiss]);

  if (isLoading) {
    return null;
  }
  return createPortal(
    <FlexRow
      ref={showBanner}
      role="status"
      aria-label="New alert"
      className="AlertBanner bg-color-0 text-0 shadow-xl gap-p75 p-1"
    >
      <div className="AlertBannerIcon flex-row f-0 rounded-full">
        <Icon path={mdiBellRingOutline} />
      </div>
      <FlexCol className="f-1 gap-p25">
        <strong>{data?.title || "New alert"}</strong>
        {data?.message && (
          <span className="text-1 font-14">{data.message}</span>
        )}
        {data && <AlertRecordsButton notification={data} onOpen={onDismiss} />}
        <ErrorComponent error={error} />
      </FlexCol>
      <Btn title="Dismiss alert" iconPath={mdiClose} onClick={onDismiss} />
    </FlexRow>,
    document.body,
  );
};

const showBanner = (element: HTMLDivElement | null) => {
  if (element && "showPopover" in element) {
    element.popover = "manual";
    element.showPopover();
  }
};
