import DataLoader from "dataloader";
import { GraphQLError } from "graphql";
import { Vendor } from "../../types/vendor.types";
import { RequestIdentity } from "../../utils/context";
import vendorAPI from "../loaders/vendor.api";

const loaders = new WeakMap<RequestIdentity, DataLoader<string, Vendor | null>>();

const createLoader = (ctx: RequestIdentity): DataLoader<string, Vendor | null> => new DataLoader(async (ids) => {
  const { vendors, message } = await vendorAPI.fetchVendorBatch([...new Set(ids)], ctx);
  if (!vendors) throw new GraphQLError(message);
  const found = new Map(vendors.map((vendor) => [vendor._id, vendor]));
  return ids.map((id) => found.get(id) ?? null);
}, { maxBatchSize: 50, cache: !ctx.live });

export const loadOutlet = (vendorId: string, ctx: RequestIdentity): Promise<Vendor | null> => {
  const loader = loaders.get(ctx) ?? createLoader(ctx);
  loaders.set(ctx, loader);
  return loader.load(vendorId);
};
