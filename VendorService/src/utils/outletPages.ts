import { clearPublic } from "./publicCache";

export const allOutlets = "outlets";
export const oneOutlet = (vendorId: string): string => `outlet:${vendorId.toLowerCase()}`;
export const clearOutletPages = (vendorId: string): Promise<void> => clearPublic(allOutlets, oneOutlet(vendorId));
