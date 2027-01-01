import { USER_TYPES } from "@common/authTypesAndConstants";
import { mdiAccountOutline, mdiAccountQuestion, mdiAccountStar } from "@mdi/js";
import React from "react";
import type { TestSelectors } from "../../Testing";
import type { DBS } from "../Dashboard/DBS";
import { SmartSelect } from "../SmartSelect";
import type { UserType } from "./useEditedAccessRule";

type P = {
  dbs: DBS;
  userTypes: UserType[];
  assignedUserTypes: ReadonlySet<string>;
  onChange: (userTypes: UserType[]) => void;
} & TestSelectors;

export const UserTypeSelect = (props: P) => {
  const { dbs, userTypes, assignedUserTypes, onChange, ...selectors } = props;

  return (
    <SmartSelect
      {...selectors}
      popupTitle="User types"
      placeholder="New or existing user type"
      fieldName="id"
      onChange={onChange}
      tableHandler={dbs.user_types}
      values={userTypes}
      getLabel={(id) => {
        let subLabel = "",
          disabledInfo = "";
        if (id === USER_TYPES.ADMIN) {
          disabledInfo = "Cannot change admin";
          subLabel = "Can always access everything";
        } else if (
          assignedUserTypes.has(id) &&
          !userTypes.some((type) => type === id)
        ) {
          disabledInfo = "Need to remove from existing access rule first";
          subLabel = "Already assigned permissions";
        } else if (
          userTypes.length &&
          userTypes.includes(USER_TYPES.PUBLIC) !== (id === USER_TYPES.PUBLIC)
        ) {
          disabledInfo = "Cannot mix 'public' with other user types";
        }

        return {
          subLabel,
          disabledInfo,
          iconLeft: {
            type: "Icon",
            style: { opacity: 0.75 },
            path:
              id === USER_TYPES.ADMIN ? mdiAccountStar
              : id === USER_TYPES.PUBLIC ? mdiAccountQuestion
              : mdiAccountOutline,
          },
        };
      }}
    />
  );
};
