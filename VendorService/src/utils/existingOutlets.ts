import VendorDB from "../models/Vendor";

// Outlets that were live before approval existed stay live; the others wait for an admin.
export const approveExistingOutlets = async (): Promise<void> => {
  const undecided = { approval: { $exists: false } };
  await VendorDB.updateMany({ ...undecided, isActive: true }, { $set: { approval: "approved" } }, { timestamps: false });
  await VendorDB.updateMany(undecided, { $set: { approval: "pending" } }, { timestamps: false });
};
