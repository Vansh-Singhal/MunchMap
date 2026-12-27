import { z } from "zod";
import { OrderableItem } from "../types/menu.types";
import { getMenuServiceUrl } from "./config";
import { toPaise } from "./money";
import { fetchService, ServiceApiError } from "./serviceApi";

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/);
const menuResponse = z.object({
  menu: z.object({
    _id: objectId,
    vendor: objectId,
    name: z.string().min(1),
    price: z.number(),
    currency: z.literal("INR"),
    isAvailable: z.boolean(),
  }),
});

export const fetchMenuItem = async (menuItemId: string): Promise<OrderableItem> => {
  const data = await fetchService(`${getMenuServiceUrl()}/${encodeURIComponent(menuItemId)}`, "Menu item");
  const result = menuResponse.safeParse(data);
  const pricePaise = result.success ? toPaise(result.data.menu.price) : undefined;
  if (!result.success || pricePaise === undefined) {
    throw new ServiceApiError(503, "Invalid menu item service response");
  }
  const { _id, vendor, name, isAvailable } = result.data.menu;
  return { _id, vendor, name, pricePaise, isAvailable };
};
