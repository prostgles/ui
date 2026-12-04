import { FlexRowWrap } from "@components/Flex";
import React from "react";
import "./CardBodyActions.css";

export const CardBodyActions = ({ actions }: { actions: React.ReactNode[] }) =>
  actions.length ?
    <FlexRowWrap className="CardActions as-end ml-auto gap-p5">
      {actions}
    </FlexRowWrap>
  : null;
