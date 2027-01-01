import { Section } from "@components/Section";
import React, { createContext, useContext } from "react";
import type { Workspace } from "../Dashboard/dashboardUtils";

export const FixedLayoutMenuWorkspaceId = createContext<
  Workspace["id"] | undefined
>(undefined);

export const DashboardMenuSection = ({
  title,
  itemCount,
  addButton,
  children,
}: {
  title: string;
  itemCount: number;
  addButton: React.ReactNode;
  children: React.ReactNode;
}) => {
  const fixedWorkspaceId = useContext(FixedLayoutMenuWorkspaceId);
  return (
    <Section
      key={fixedWorkspaceId}
      open={!fixedWorkspaceId}
      title={<span className="text-muted text-ellipsis">{title}</span>}
      titleIconPath=""
      titleRightContent={(open) => (
        <>
          {!open && <span className="text-2 mr-p5 font-14">{itemCount}</span>}
          <div className="flex-row ai-center ml-auto">{addButton}</div>
        </>
      )}
      disableFullScreen
      className="f-0 b-0"
      btnProps={{
        title,
        size: "small",
        className: "f-0 min-w-0 p-p5 ta-left font-normal jc-start",
      }}
      contentClassName="flex-col min-h-0"
      contentStyle={{ maxHeight: "30vh" }}
    >
      {children}
    </Section>
  );
};
