import { Schema, model, Types  } from "mongoose";

export interface OutletEvent {
  eventId: string;
  type: "updated" | "removed";
  occurredAt: Date;
}

export interface Vendor {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  outletName: string;
  location: string;
  campus?: string;
  openingHours?: string;
  description?: string;
  imageUrl?: string;
  phone?: string;
  isOpen: boolean;
  isActive: boolean;
  ownerDeleted?: boolean;
  pendingEvents: OutletEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const OutletEventSchema = new Schema<OutletEvent>({
  eventId: { type: String, required: true },
  type: { type: String, required: true },
  occurredAt: { type: Date, required: true },
}, { _id: false });

const VendorSchema = new Schema<Vendor>(
  {
    user: {
      type: Schema.Types.ObjectId,
      required: true,
      unique: true,
    },
    outletName: {
      type: String,
      required: true,
    },
    location: {
      type: String,
      required: true,
    },
    openingHours: {
      type: String,
    },
    campus: { type: String },
    description: { type: String },
    imageUrl: { type: String },
    phone: { type: String },
    isOpen: {
      type: Boolean,
      default: false,
    },
    isActive: { type: Boolean, default: false },
    ownerDeleted: { type: Boolean, select: false },
    pendingEvents: { type: [OutletEventSchema], select: false },
  },
  { timestamps: true }
);

VendorSchema.index({ isActive: 1, _id: 1 });
VendorSchema.index({ "pendingEvents.eventId": 1 }, { sparse: true });

const VendorDB = model<Vendor>("Vendor", VendorSchema);
export default VendorDB;
