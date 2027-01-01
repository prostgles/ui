import type {
  DetailedFilter,
  GroupedDetailedFilter,
} from "@common/filterUtils";
import { isJoinedFilter } from "@common/filterUtils";
import Btn, { type BtnProps } from "@components/Btn";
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
  buttonProps?: Omit<
    BtnProps,
    "loading" | "onClick" | "onClickMessage" | "onClickPromise"
  >;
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
  buttonProps = {
    iconPath: mdiSearchWeb,
    title: "View more",
    "data-command": "ViewMoreSmartCardList",
  },
}: ViewMoreSmartCardListProps) => {
  const project = usePrgl();
  const { db, sql, tables, methods } = prgl ?? project;
  const [showList, setShowList] = useState(false);
  const { popupProps, listProps } = useSmartCardListPopup(ftable, popupTitle);
  const minimisedSearchFilter = useMemo(
    () => searchFilter?.map(minimiseFilter),
    [searchFilter],
  );
  const fieldConfigs = useJoinedSectionFieldConfigs({
    sectionTable: ftable,
    tables,
    tableName: rootTableName,
  });
  const onClose = () => setShowList(false);
  const renderButton = (loading: boolean) => (
    <Btn
      {...buttonProps}
      loading={loading && "skeleton"}
      onClick={(event) => {
        event.stopPropagation();
        setShowList(true);
      }}
    />
  );

  if (!showList) {
    return renderButton(false);
  }

  return (
    <SmartCardList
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
      getActions={getActions && ((row) => getActions(row, onClose))}
      fieldConfigs={ftable.card ? undefined : fieldConfigs}
      noDataComponent={
        <InfoRow className=" " color="info" variant="filled">
          No records
        </InfoRow>
      }
      renderContainer={(content) => (
        <>
          {renderButton(!content)}
          {content && (
            <Popup
              {...popupProps}
              onClose={onClose}
              positioning="center"
              showFullscreenToggle={{}}
              clickCatchStyle={{ opacity: 0.2 }}
            >
              {content}
            </Popup>
          )}
        </>
      )}
    />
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
