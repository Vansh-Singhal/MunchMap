import { GQLContext, RequestIdentity } from "../../utils/context";
import { InputWrapper } from "../../types/user.types";
import { CreateMenuInput, MenuIdInput, MenuItem, VendorMenuInput, MenuPaginationInput,
  UpdateMenuInput, MenuListingInput, MenuAvailabilityInput, MenuUpdateResponse } from "../../types/menu.types";
import { MenuEvent } from "../../types/event.types";
import { VendorIdInput } from "../../types/vendor.types";
import menuAPI from "../loaders/menu.api";
import { livePubSub, menuTopic } from "../utils/livePubSub";
import { loadOutlet } from "../utils/outletLoader";
import { resetNestedMenus } from "../utils/nestedMenus";
import { visibleOutletId } from "../utils/visibleOutlet";

export const menuResolvers = {
  MenuItem: {
    outlet: ({ vendor }: MenuItem, _: unknown, ctx: GQLContext) => loadOutlet(vendor, ctx),
  },
  Query: {
    getMenuItemsByVendor: (_: unknown, { input }: InputWrapper<VendorMenuInput>, ctx: GQLContext) =>
      menuAPI.getMenuItemsByVendor(input, ctx),
    getMenuItemById: (_: unknown, { input }: InputWrapper<MenuIdInput>, ctx: GQLContext) =>
      menuAPI.getMenuItemById(input.menuId, ctx),
    myMenuItems: (_: unknown, { input }: { input?: MenuPaginationInput }, ctx: GQLContext) =>
      menuAPI.myMenuItems(input, ctx),
    getMyMenuItemById: (_: unknown, { input }: InputWrapper<MenuIdInput>, ctx: GQLContext) =>
      menuAPI.getMyMenuItemById(input.menuId, ctx),
  },
  Mutation: {
    createMenuItem: (_: unknown, { input }: InputWrapper<CreateMenuInput>, ctx: GQLContext) =>
      menuAPI.createMenuItem(input, ctx),
    updateMenuItem: (_: unknown, { input }: InputWrapper<UpdateMenuInput>, ctx: GQLContext) =>
      menuAPI.updateMenuItem(input, ctx),
    updateMenuListing: (_: unknown, { input }: InputWrapper<MenuListingInput>, ctx: GQLContext) =>
      menuAPI.updateMenuListing(input, ctx),
    updateMenuAvailability: (_: unknown, { input }: InputWrapper<MenuAvailabilityInput>, ctx: GQLContext) =>
      menuAPI.updateMenuAvailability(input, ctx),
  },
  Subscription: {
    menuUpdated: {
      subscribe: async (_: unknown, { input }: InputWrapper<VendorIdInput>, ctx: RequestIdentity) =>
        livePubSub.asyncIterableIterator<MenuEvent>(menuTopic(await visibleOutletId(input.vendorId, ctx))),
      resolve: async ({ menuItemId }: MenuEvent, _: unknown, ctx: RequestIdentity): Promise<MenuUpdateResponse> => {
        resetNestedMenus(ctx);
        return { ...await menuAPI.getMenuItemById(menuItemId, ctx), menuItemId };
      },
    },
  },
};
