import axios from "axios";
import { getRequestId } from "../utils/logger";

export const traceServiceCalls = (): void => {
  axios.interceptors.request.use((request) => {
    request.headers.set("X-Request-Id", getRequestId());
    return request;
  });
};
