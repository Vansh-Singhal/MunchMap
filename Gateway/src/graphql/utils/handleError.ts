import axios from "axios";
import { APIErrorResponse, ValidationIssue } from "../../types/apiError.types";
import { errorName, logger } from "../../utils/logger";

const isValidationIssue = (value: unknown): value is ValidationIssue => {
  return typeof value === "object" && value !== null &&
    "field" in value && typeof value.field === "string" &&
    "message" in value && typeof value.message === "string";
};

export const handleError = (error: unknown): APIErrorResponse => {
  if (axios.isAxiosError<unknown>(error)) {
    // Do not log Axios request objects: they contain forwarded credentials.
    const status = error.response?.status;
    logger[status && status < 500 ? "info" : "error"]({ status: status ?? "unavailable" }, "Downstream request failed");
    const data = error.response?.data;
    if (typeof data === "object" && data !== null) {
      const response: APIErrorResponse = {
        success: false,
        message: "message" in data && typeof data.message === "string"
          ? data.message : "Something went wrong",
      };
      if ("errors" in data && Array.isArray(data.errors)) {
        response.errors = data.errors.filter(isValidationIssue);
      }
      return response;
    }
  } else {
    logger.error({ reason: errorName(error) }, "Gateway request failed");
  }
  return { success: false, message: "Internal server error" };
};
