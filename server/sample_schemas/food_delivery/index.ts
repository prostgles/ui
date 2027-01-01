import { readFileSync } from "fs";
import { join } from "path";

export { onMount } from "./onMount";
export { default as connection } from "./connection";
export { default as schemaDiagram } from "./schemaDiagram";
export { workspaceConfig } from "./workspaceConfig";
export const onInitSQL = readFileSync(join(__dirname, "../onInit.sql"), "utf8");
