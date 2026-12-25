import { envNames } from "@common/envNames";
export const isDocker = Boolean(process.env[envNames.isDocker]);
