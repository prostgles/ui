import type { Response } from "express";
import { join } from "path";
import { DIRECTORIES } from "../electronConfig";

export const sendClientIndex = (res: Response) => {
  /* Each build replaces the hashed bundles referenced by this document. */
  res.set("Cache-Control", "no-store");
  res.sendFile(join(DIRECTORIES.CLIENT_BUILD, "index.html"));
};
