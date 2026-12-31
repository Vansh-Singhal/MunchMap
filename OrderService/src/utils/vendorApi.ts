import { z } from "zod";
import { Outlet } from "../types/vendor.types";
import { getVendorServiceUrl } from "./config";
import { fetchService, ServiceApiError } from "./serviceApi";

const outletResponse = z.object({
  vendor: z.object({
    _id: z.string().regex(/^[a-fA-F0-9]{24}$/),
    outletName: z.string().min(1),
    isActive: z.boolean(),
    isOpen: z.boolean(),
  }),
});

const fetchOutlet = async (path: string, token?: string): Promise<Outlet> => {
  const result = outletResponse.safeParse(await fetchService(`${getVendorServiceUrl()}${path}`, "Outlet", token));
  if (!result.success) throw new ServiceApiError(503, "Invalid outlet service response");
  return result.data.vendor;
};

export const fetchPublicOutlet = (vendorId: string): Promise<Outlet> =>
  fetchOutlet(`/${encodeURIComponent(vendorId)}`);
export const fetchOwnOutlet = (token: string): Promise<Outlet> => fetchOutlet("/me", token);
