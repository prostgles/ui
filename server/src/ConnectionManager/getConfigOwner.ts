import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBS } from "@src/index";

export const getConfigOwner = async (dbs: DBS) => {
  const owner = await dbs.users.findOne(
    { type: USER_TYPES.ADMIN, status: "active" },
    { select: { id: 1 }, orderBy: { created: 1, id: 1 } },
  );
  if (!owner) {
    throw new Error("An admin must own configured resources");
  }
  return owner;
};
