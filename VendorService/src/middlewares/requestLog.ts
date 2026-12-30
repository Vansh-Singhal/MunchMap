import { RequestHandler } from "express";
import { getRequestId, logger, withRequestId } from "../utils/logger";
import { requestDuration } from "../utils/operations";

export const logRequests: RequestHandler = (req, res, next) => withRequestId(req.get("X-Request-Id"), () => {
  const startedAt = performance.now(), requestId = getRequestId();
  res.setHeader("X-Request-Id", requestId);
  res.on("close", () => {
    const seconds = (performance.now() - startedAt) / 1000;
    const route = `${req.baseUrl}${req.route?.path ?? ""}` || "unmatched";
    requestDuration.observe({ method: req.method, route, status: res.statusCode }, seconds);
    logger.info({
      requestId, method: req.method, path: req.originalUrl.split("?")[0], status: res.statusCode, ms: Math.round(seconds * 1000),
    }, "Request answered");
  });
  next();
});
