import { Request, Response } from "express";
import VendorDB from "../models/Vendor";
import { CreateVendorBody, OutletApprovalBody, UpdateVendorBody, VendorBatchQuery, VendorListQuery } from "../types/createVendorBody";
import { VendorAuthRequest } from "../types/authRequest";
import { handleError, handleVendorError } from "../utils/handleError";
import { dispatchOutletEvents, outletEvent } from "../utils/outletEvents";
import { allOutlets, clearOutletPages, oneOutlet } from "../utils/outletPages";
import { readPublic } from "../utils/publicCache";
import { wantsLive } from "../utils/wantsLive";

// Public responses exclude the account association. Outlet _id remains public.
const publicFields = "-user -__v";
const visibleOutlets = (req: VendorAuthRequest) => req.viewerRole === "admin" ? {} : { isActive: true };

export const createVendor = async (
  req: VendorAuthRequest<Record<string, string>, CreateVendorBody>,
  res: Response
): Promise<Response> => {
  if (!req.vendorUserId) return handleError(res, "Authentication required", 401);
  try {
    // The unique user index enforces one outlet even for simultaneous requests.
    const vendor = await new VendorDB({
      ...req.body,
      user: req.vendorUserId,
      isOpen: false,
      isActive: false,
    }).save();
    const { user: _user, __v: _version, pendingEvents: _events, ...outlet } = vendor.toObject();
    return res.status(201).json({ success: true, message: "Vendor created successfully", vendor: outlet });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const getMyVendor = async (req: VendorAuthRequest, res: Response): Promise<Response> => {
  if (!req.vendorUserId) return handleError(res, "Authentication required", 401);
  try {
    const vendor = await VendorDB.findOne({ user: req.vendorUserId }).select(publicFields);
    if (!vendor) return handleError(res, "Vendor not found", 404);
    return res.status(200).json({ success: true, message: "Vendor retrieved successfully", vendor });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const getVendorByUserId = async (
  req: VendorAuthRequest<{ userId: string }>, res: Response
): Promise<Response> => {
  try {
    const { userId } = req.params;
    const visible = req.vendorUserId === userId ? {} : visibleOutlets(req);
    const vendor = await VendorDB.findOne({ user: userId, ...visible }).select(publicFields);
    if (!vendor) return handleError(res, "Vendor not found", 404);
    return res.status(200).json({ success: true, message: "Vendor retrieved successfully", vendor });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const getVendorById = async (
  req: VendorAuthRequest<{ vendorId: string }>, res: Response
): Promise<Response> => {
  try {
    const { vendorId } = req.params;
    const live = req.viewerRole === "admin" || wantsLive(req);
    const body = await readPublic(oneOutlet(vendorId), "details", live, async () => {
      const vendor = await VendorDB.findOne({ _id: vendorId, ...visibleOutlets(req) }).select(publicFields);
      return vendor ? JSON.stringify({ success: true, message: "Vendor retrieved successfully", vendor }) : undefined;
    });
    return body ? res.status(200).type("json").send(body) : handleError(res, "Vendor not found", 404);
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const getAllVendors = async (req: VendorAuthRequest, res: Response): Promise<Response> => {
  try {
    const { offset, limit, approval }: VendorListQuery = res.locals.validatedQuery;
    if (approval && req.viewerRole !== "admin") return handleError(res, "Admin access required", 403);
    const filter = { ...visibleOutlets(req), ...(approval ? { approval, ownerDeleted: { $ne: true } } : {}) };
    const live = req.viewerRole === "admin" || wantsLive(req);
    const body = await readPublic(allOutlets, `${offset}:${limit}`, live, async () => {
      const [vendors, total] = await Promise.all([
        VendorDB.find(filter).sort({ _id: 1 }).skip(offset).limit(limit).select(publicFields),
        VendorDB.countDocuments(filter),
      ]);
      return JSON.stringify({
        success: true, message: "Vendors retrieved successfully", vendors,
        total, offset, limit, count: vendors.length,
      });
    });
    return res.status(200).type("json").send(body);
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const getVendorBatch = async (req: VendorAuthRequest, res: Response): Promise<Response> => {
  try {
    const { ids }: VendorBatchQuery = res.locals.validatedQuery;
    const vendors = await VendorDB.find({ _id: { $in: ids }, ...visibleOutlets(req) }).select(publicFields);
    return res.status(200).json({ success: true, message: "Vendors retrieved successfully", vendors, count: vendors.length });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const getOutletOwner = async (req: Request<{ vendorId: string }>, res: Response): Promise<Response> => {
  try {
    const vendor = await VendorDB.findOne({ _id: req.params.vendorId, ownerDeleted: { $ne: true } }).select("user");
    if (!vendor) return handleError(res, "Vendor not found", 404);
    return res.status(200).json({ success: true, message: "Owner found", owner: vendor.user });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const updateVendor = async (
  req: VendorAuthRequest<{ vendorId: string }, UpdateVendorBody>, res: Response
): Promise<Response> => {
  if (!req.vendorUserId) return handleError(res, "Authentication required", 401);
  try {
    const vendor = await VendorDB.findOneAndUpdate(
      { _id: req.params.vendorId, user: req.vendorUserId },
      { $set: req.body, $push: { pendingEvents: outletEvent("updated") } },
      { returnDocument: "after", runValidators: true }
    ).select(publicFields);
    if (!vendor) return handleError(res, "Owned outlet not found", 404);
    await clearOutletPages(req.params.vendorId);
    void dispatchOutletEvents();
    return res.status(200).json({ success: true, message: "Vendor updated successfully", vendor });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

const setVendorActivation = async (
  req: VendorAuthRequest<{ vendorId: string }>, res: Response, isActive: boolean
): Promise<Response> => {
  if (!req.vendorUserId) return handleError(res, "Authentication required", 401);
  try {
    const vendor = await VendorDB.findOneAndUpdate(
      { _id: req.params.vendorId, user: req.vendorUserId, ownerDeleted: { $ne: true },
        ...(isActive ? { approval: "approved" } : {}) },
      { $set: isActive ? { isActive: true } : { isActive: false, isOpen: false },
        $push: { pendingEvents: outletEvent("updated") } },
      { returnDocument: "after", runValidators: true }
    ).select(publicFields);
    if (!vendor) {
      const waiting = isActive && await VendorDB.exists({
        _id: req.params.vendorId, user: req.vendorUserId, ownerDeleted: { $ne: true },
      });
      return waiting ? handleError(res, "An admin has to approve this outlet first", 409)
        : handleError(res, "Owned outlet not found", 404);
    }
    await clearOutletPages(req.params.vendorId);
    void dispatchOutletEvents();
    return res.status(200).json({ success: true, message: `Vendor ${isActive ? "activated" : "deactivated"} successfully`, vendor });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const activateVendor = (req: VendorAuthRequest<{ vendorId: string }>, res: Response): Promise<Response> =>
  setVendorActivation(req, res, true);

export const deactivateVendor = (req: VendorAuthRequest<{ vendorId: string }>, res: Response): Promise<Response> =>
  setVendorActivation(req, res, false);

export const decideOutletApproval = async (
  req: VendorAuthRequest<{ vendorId: string }, OutletApprovalBody>, res: Response
): Promise<Response> => {
  try {
    const { approval } = req.body, outlet = { _id: req.params.vendorId, ownerDeleted: { $ne: true } };
    const changed = await VendorDB.findOneAndUpdate(
      { ...outlet, approval: { $ne: approval } },
      { $set: { approval, ...(approval === "rejected" ? { isActive: false, isOpen: false } : {}) },
        $push: { pendingEvents: outletEvent(approval) } },
      { returnDocument: "after", runValidators: true }
    ).select(publicFields);
    const vendor = changed ?? await VendorDB.findOne(outlet).select(publicFields);
    if (!vendor) return handleError(res, "Outlet not found", 404);
    if (changed) {
      await clearOutletPages(req.params.vendorId);
      void dispatchOutletEvents();
    }
    return res.status(200).json({ success: true, message: `Outlet ${approval}`, vendor });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};

export const updateVendorStatus = async (
  req: VendorAuthRequest<{ vendorId: string }, { isOpen: boolean }>, res: Response
): Promise<Response> => {
  if (!req.vendorUserId) return handleError(res, "Authentication required", 401);
  try {
    const vendor = await VendorDB.findOneAndUpdate(
      { _id: req.params.vendorId, user: req.vendorUserId,
        ...(req.body.isOpen ? { isActive: true } : {}) },
      { $set: { isOpen: req.body.isOpen }, $push: { pendingEvents: outletEvent("updated") } },
      { returnDocument: "after", runValidators: true }
    ).select(publicFields);
    if (!vendor) {
      const ownedOutlet = await VendorDB.findOne({ _id: req.params.vendorId, user: req.vendorUserId }).select("isActive");
      if (ownedOutlet && req.body.isOpen && !ownedOutlet.isActive) {
        return handleError(res, "Activate the outlet before opening it", 409);
      }
      return handleError(res, "Owned outlet not found", 404);
    }
    await clearOutletPages(req.params.vendorId);
    void dispatchOutletEvents();
    return res.status(200).json({ success: true, message: `Vendor status updated to ${vendor.isOpen ? "open" : "closed"}`, vendor });
  } catch (error: unknown) {
    return handleVendorError(res, error);
  }
};
