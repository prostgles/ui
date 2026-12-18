import Btn from "@components/Btn";
import { PERFORMANCE_ATTRIBUTES } from "@common/performanceMonitor";
import PopupMenu from "@components/PopupMenu";
import { mdiChevronDown } from "@mdi/js";
import React, {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ColumnsMenu } from "../../W_Table/ColumnMenu/ColumnsMenu";
import type { CommonWindowProps } from "../Dashboard";
import type { PerformanceMonitor } from "./createPerformanceMonitor";
import { FlexCol } from "@components/Flex";

export const PerformanceView = ({
  monitor,
  w,
  prgl,
  suggestions,
  isReadonly,
  children,
}: Pick<CommonWindowProps, "w" | "prgl" | "suggestions" | "isReadonly"> & {
  monitor: PerformanceMonitor;
  children: React.ReactNode;
}) => {
  const viewId = w.id;
  const paused = useSyncExternalStore(monitor.subscribe, () =>
    monitor.isPaused(viewId),
  );
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    if (!root.current) return;
    const unregister = monitor.register(viewId, root.current);
    /* Persist recovery state before any view content can block rendering. */
    setReady(true);
    return unregister;
  }, [monitor, viewId]);
  const track = (event: React.SyntheticEvent) => {
    if (!(event.target instanceof Element)) return;
    const owner = event.target.closest(`[${PERFORMANCE_ATTRIBUTES.view}]`);
    /* Portaled headers and popups still belong to this React subtree. */
    if (!owner || owner === root.current) monitor.track(viewId);
  };
  return (
    <FlexCol
      ref={root}
      className="gap-0 f-1 min-h-0 min-w-0"
      {...{ [PERFORMANCE_ATTRIBUTES.view]: viewId }}
      onPointerDownCapture={track}
      onKeyDownCapture={track}
    >
      {paused ?
        <div className="p-2 flex-col gap-1 ai-start">
          <strong>View paused</strong>
          <span>This view was paused due to unresponsiveness.</span>
          <Btn onClick={() => monitor.resume(viewId)}>Resume view</Btn>
          {!isReadonly && w.type === "table" && (
            <PopupMenu
              title="Edit columns"
              positioning="beneath-left"
              button={
                <Btn iconPath={mdiChevronDown} iconPosition="right">
                  Edit columns
                </Btn>
              }
              render={(onClose) => (
                <ColumnsMenu
                  w={w}
                  db={prgl.db}
                  sql={prgl.sql}
                  tables={prgl.tables}
                  suggestions={suggestions}
                  nestedColumnOpts={undefined}
                  onClose={onClose}
                />
              )}
            />
          )}
        </div>
      : ready ?
        children
      : null}
    </FlexCol>
  );
};
