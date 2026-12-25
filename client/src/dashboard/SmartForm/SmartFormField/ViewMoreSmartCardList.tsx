import type {
  DetailedFilter,
  GroupedDetailedFilter,
} from "@common/filterUtils";
import { isJoinedFilter } from "@common/filterUtils";
import Btn from "@components/Btn";
import { InfoRow } from "@components/InfoRow";
import Popup from "@components/Popup/Popup";
import { mdiSearchWeb } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type { AnyObject } from "prostgles-types";
import React, { useMemo, useState } from "react";
import type { PrglCore } from "../../../App";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import {
  SmartCardList,
  type SmartCardListProps,
} from "../../SmartCardList/SmartCardList";
import { useSmartCardListPopup } from "../../SmartCardList/useSmartCardListPopup";
import { useJoinedSectionFieldConfigs } from "../JoinedRecords/useJoinedSectionFieldConfigs";
import { usePromise } from "prostgles-client";
import Loading from "@components/Loader/Loading";
import { getTableCardFieldConfigs } from "./getTableCardFieldConfigs";

export type ViewMoreSmartCardListProps = Pick<
  SmartCardListProps,
  "filter" | "realtime"
> & {
  prgl?: PrglCore;
  ftable: DBSchemaTableWJoins;
  searchFilter: (DetailedFilter | GroupedDetailedFilter)[] | undefined;
  getActions:
    | ((row: AnyObject, onClosePopup: VoidFunction) => React.ReactNode)
    | undefined;
  rootTableName?: string;
  popupTitle?: string;
  renderButton?: (props: {
    onClick: React.MouseEventHandler<HTMLButtonElement>;
  }) => React.ReactNode;
};
export const ViewMoreSmartCardList = ({
  prgl,
  ftable,
  filter,
  realtime,
  searchFilter,
  getActions,
  rootTableName,
  popupTitle,
  renderButton,
}: ViewMoreSmartCardListProps) => {
  const project = usePrgl();
  const { db, sql, tables, methods } = prgl ?? project;
  const [anchorEl, setAnchorEl] = useState<HTMLElement>();
  const { popupProps, listProps } = useSmartCardListPopup(ftable, popupTitle);
  const minimisedSearchFilter = useMemo(
    () => searchFilter?.map(minimiseFilter),
    [searchFilter],
  );
  const cardFieldConfigs = usePromise(async () => {
    if (!anchorEl || !ftable.card) return;
    return getTableCardFieldConfigs({ table: ftable, tables, db, methods });
  }, [anchorEl, ftable, tables, db, methods]);

  const fieldConfigs = useJoinedSectionFieldConfigs({
    sectionTable: ftable,
    tables,
    tableName: rootTableName,
  });

  return (
    <>
      {renderButton?.({
        onClick: (event) => {
          event.stopPropagation();
          setAnchorEl(event.currentTarget);
        },
      }) ?? (
        <Btn
          iconPath={mdiSearchWeb}
          title="View more"
          data-command="ViewMoreSmartCardList"
          onClick={(event) => {
            event.stopPropagation();
            setAnchorEl(event.currentTarget);
          }}
        />
      )}
      {anchorEl && (
        <Popup
          {...popupProps}
          onClose={() => setAnchorEl(undefined)}
          anchorEl={anchorEl}
          onClickClose={false}
          positioning="center"
          showFullscreenToggle={{}}
          clickCatchStyle={{ opacity: 0.2 }}
        >
          {ftable.card && !cardFieldConfigs ?
            <Loading />
          : <SmartCardList
              {...listProps}
              db={db}
              className="f-1"
              sql={sql}
              methods={methods}
              tables={tables}
              tableName={ftable.name}
              excludeNulls={true}
              filter={filter}
              realtime={realtime}
              searchFilter={minimisedSearchFilter}
              getActions={
                getActions ?
                  (row) => getActions(row, () => setAnchorEl(undefined))
                : undefined
              }
              fieldConfigs={cardFieldConfigs ?? fieldConfigs}
              noDataComponent={
                <InfoRow className=" " color="info" variant="filled">
                  No records
                </InfoRow>
              }
            />
          }
        </Popup>
      )}
    </>
  );
};

const minimiseFilter = <Filter extends DetailedFilter | GroupedDetailedFilter>(
  filter: Filter,
): Filter => {
  if ("$and" in filter) {
    return { ...filter, $and: filter.$and.map(minimiseFilter) };
  }
  if ("$or" in filter) {
    return { ...filter, $or: filter.$or.map(minimiseFilter) };
  }
  if (isJoinedFilter(filter)) {
    return {
      ...filter,
      minimised: true,
      filter: minimiseFilter(filter.filter),
    };
  }
  return { ...filter, minimised: true };
};
