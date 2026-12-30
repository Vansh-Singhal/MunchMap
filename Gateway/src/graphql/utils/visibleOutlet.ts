import { GraphQLError } from "graphql";
import { RequestIdentity } from "../../utils/context";
import vendorAPI from "../loaders/vendor.api";

export const visibleOutletId = async (vendorId: string, ctx: RequestIdentity): Promise<string> => {
  const { vendor, message } = await vendorAPI.fetchVendor(vendorId, ctx);
  if (!vendor) throw new GraphQLError(message);
  return vendor._id;
};
