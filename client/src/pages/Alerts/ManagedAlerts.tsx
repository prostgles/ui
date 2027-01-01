import React from "react";
import type { DBSchemaTableWJoins } from "../../dashboard/Dashboard/dashboardUtils";
import {
  SmartCardList,
  type SmartCardListHeaderTargets,
} from "../../dashboard/SmartCardList/SmartCardList";
import { usePrgl } from "../ProjectConnection/PrglContextProvider";

export const ManagedAlerts = ({
  table,
  headerTargets,
}: {
  table: DBSchemaTableWJoins;
  headerTargets: SmartCardListHeaderTargets;
}) => {
  const prgl = usePrgl();
  const isDelivery = table.managedTableType === "alert-deliveries";
  return (
    <SmartCardList
      key={table.name}
      {...prgl}
      tableName={table.name}
      realtime={!!prgl.db[table.name]?.subscribe}
      headerTargets={headerTargets}
      showTopBar={{
        sort: true,
        ...(!isDelivery && {
          insert: {
            defaultData: {
              created_by: prgl.user?.id,
              enabled: false,
            },
          },
        }),
      }}
      noDataComponent={
        <div className="p-p5">
          {isDelivery ? "No deliveries yet" : "No configured alerts"}
        </div>
      }
    />
  );
};
