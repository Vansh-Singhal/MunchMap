import VendorDB from "../models/Vendor";
import { userDeletedSchema } from "../types/events";
import { dispatchOutletEvents, outletEvent } from "../utils/outletEvents";
import { clearOutletPages } from "../utils/outletPages";

export const handleUserDeleted = async (event: unknown): Promise<void> => {
  const { userId } = userDeletedSchema.parse(event);
  const outlet = await VendorDB.findOneAndUpdate({ user: userId, ownerDeleted: { $ne: true } }, {
    $set: { ownerDeleted: true, isActive: false, isOpen: false }, $push: { pendingEvents: outletEvent("removed") },
  });
  if (!outlet) return;
  await clearOutletPages(outlet.id);
  void dispatchOutletEvents();
};
