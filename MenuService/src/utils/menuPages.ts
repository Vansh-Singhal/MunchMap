import { clearPublic } from "./publicCache";

export const outletMenu = (vendorId: string): string => `outlet:${vendorId}`;
export const oneItem = (menuId: string): string => `item:${menuId.toLowerCase()}`;
export const clearMenuPages = (vendorId: string, menuId: string): Promise<void> =>
  clearPublic(outletMenu(vendorId), oneItem(menuId));
