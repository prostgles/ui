import { CHANNELS } from "prostgles-types";
import type { CoreParams } from "../../../server/node_modules/prostgles-client/dist/prostgles";
import type { PageWIds } from "./utils";

export const trackTableRequests = (page: PageWIds, tableName: string) => {
  const requests: CoreParams[] = [];
  const channelPrefix = `[${JSON.stringify(CHANNELS._preffix)},`;
  page.on("websocket", (socket) => {
    socket.on("framesent", ({ payload }) => {
      if (typeof payload !== "string") {
        return;
      }
      const packet = payload.slice(payload.indexOf("["));
      if (packet.startsWith(channelPrefix)) {
        const [, request]: [string, CoreParams] = JSON.parse(packet);
        if (request.tableName === tableName) {
          requests.push(request);
        }
      }
    });
  });
  return requests;
};
