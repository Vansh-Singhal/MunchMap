import { InputWrapper } from "../../types/user.types";
import {
  CreateVendorInput, VendorIdInput, VendorUserIdInput, VendorPaginationInput,
  UpdateVendorInput, UpdateVendorStatusInput, OutletDecisionInput, Vendor, VendorResponse, VendorListResponse,
} from "../../types/vendor.types";
import { GQLContext, RequestIdentity } from "../../utils/context";
import { OutletEvent } from "../../types/event.types";
import { MenuListResponse, MenuPaginationInput } from "../../types/menu.types";
import menuAPI from "../loaders/menu.api";
import vendorAPI from "../loaders/vendor.api";
import { livePubSub, outletTopic } from "../utils/livePubSub";
import { countNestedMenu, resetNestedMenus } from "../utils/nestedMenus";
import { visibleOutletId } from "../utils/visibleOutlet";

export const vendorResolvers = {
  Vendor: {
    menuItems: async (
      { _id }: Vendor, { input }: { input?: MenuPaginationInput }, context: GQLContext
    ): Promise<MenuListResponse> => {
      countNestedMenu(context);
      return menuAPI.getMenuItemsByVendor({ ...input, vendorId: _id }, context);
    },
  },

  Query: {
    myVendor: async (_: unknown, __: unknown, context: GQLContext): Promise<VendorResponse> => {
      return vendorAPI.getMe(context);
    },
    getAllVendors: async (
      _: unknown, { input }: { input?: VendorPaginationInput }, context: GQLContext
    ): Promise<VendorListResponse> => {
      return vendorAPI.fetchAllVendors(input, context);
    },
    getVendorById: async (
      _: unknown, { input }: InputWrapper<VendorIdInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.fetchVendor(input.vendorId, context);
    },
    getVendorByUserId: async (
      _: unknown, { input }: InputWrapper<VendorUserIdInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.fetchVendorByUserId(input.userId, context);
    },
  },

  Mutation: {
    createVendor: async (
      _: unknown, { input }: InputWrapper<CreateVendorInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.createVendor(input, context);
    },
    updateVendor: async (
      _: unknown, { input }: InputWrapper<UpdateVendorInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.updateVendor(input.vendorId, input.input, context);
    },
    updateVendorStatus: async (
      _: unknown, { input }: InputWrapper<UpdateVendorStatusInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.updateStatus(input.vendorId, input.isOpen, context);
    },
    activateVendor: async (
      _: unknown, { input }: InputWrapper<VendorIdInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.activateVendor(input.vendorId, context);
    },
    deactivateVendor: async (
      _: unknown, { input }: InputWrapper<VendorIdInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.deactivateVendor(input.vendorId, context);
    },
    decideOutletApproval: async (
      _: unknown, { input }: InputWrapper<OutletDecisionInput>, context: GQLContext
    ): Promise<VendorResponse> => {
      return vendorAPI.decideApproval(input.vendorId, input.approval, context);
    },
  },

  Subscription: {
    outletUpdated: {
      subscribe: async (_: unknown, { input }: InputWrapper<VendorIdInput>, context: RequestIdentity) =>
        livePubSub.asyncIterableIterator<OutletEvent>(outletTopic(await visibleOutletId(input.vendorId, context))),
      resolve: ({ vendorId }: OutletEvent, _: unknown, context: RequestIdentity): Promise<VendorResponse> => {
        resetNestedMenus(context);
        return vendorAPI.fetchVendor(vendorId, context);
      },
    },
  },
};
