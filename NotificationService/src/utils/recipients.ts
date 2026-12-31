import { z } from "zod";
import { getServiceKey, getUserServiceUrl, getVendorServiceUrl } from "./config";
import { getRequestId } from "./logger";

const accountResponse = z.object({ user: z.object({ name: z.string(), email: z.string() }) });
const ownerResponse = z.object({ owner: z.string().regex(/^[a-f\d]{24}$/i) });

const fetchInternal = async <T>(url: string, schema: z.ZodType<T>): Promise<T | undefined> => {
  const response = await fetch(url, {
    headers: { "X-Service-Key": getServiceKey(), "X-Request-Id": getRequestId() }, signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`Internal lookup failed with ${response.status}`);
  const result = schema.safeParse(await response.json());
  if (!result.success) throw new Error("Invalid internal response");
  return result.data;
};

export const fetchAccount = async (userId: string): Promise<{ name: string; email: string } | undefined> =>
  (await fetchInternal(`${getUserServiceUrl()}/internal/users/${userId}`, accountResponse))?.user;

export const fetchOutletOwner = async (vendorId: string): Promise<string | undefined> =>
  (await fetchInternal(`${getVendorServiceUrl()}/internal/${vendorId}/owner`, ownerResponse))?.owner;
