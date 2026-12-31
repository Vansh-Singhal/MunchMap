import { getRequestId } from "./logger";

export class ServiceApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export const fetchService = async (url: string, resource: string, token?: string): Promise<object> => {
  try {
    const response = await fetch(url, {
      headers: {
        "X-Request-Id": getRequestId(),
        "Cache-Control": "no-cache",
        ...(token ? { Cookie: `token=${encodeURIComponent(token)}` } : {}),
      },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) throw new ServiceApiError(404, `${resource} not found`);
    if (response.status === 401 || response.status === 403) {
      throw new ServiceApiError(response.status, `${resource} authorization failed`);
    }
    if (!response.ok) throw new ServiceApiError(503, `${resource} service unavailable`);
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || !("success" in data) || data.success !== true) {
      throw new ServiceApiError(503, `Invalid ${resource.toLowerCase()} service response`);
    }
    return data;
  } catch (error: unknown) {
    if (error instanceof ServiceApiError) throw error;
    throw new ServiceApiError(503, `${resource} service unavailable`);
  }
};
